import io
import tempfile
import time
from threading import Event
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch, Mock

import requests
from PIL import Image
from django.contrib.auth import get_user_model
from django.core.cache import cache, caches
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import close_old_connections
from django.test import TransactionTestCase, override_settings
from rest_framework.test import APITestCase, APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.dropoff_points.models import DropoffPoint
from apps.organizations.models import Organization
from apps.rewards.models import Reward, UserReward
from .ai_service import analyze_food_with_gemini, calculate_points_reward, estimate_portions
from .models import FoodRequest

User = get_user_model()


@override_settings(
    GEMINI_API_KEY='', GEMINI_API_KEYS='',
    CACHES={alias: {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': alias}
            for alias in ('default', 'ai_vision')},
)
class RequestPermissionsTests(APITestCase):
    def setUp(self):
        cache.clear()
        caches['ai_vision'].clear()
        media = tempfile.TemporaryDirectory()
        self.addCleanup(media.cleanup)
        settings = self.settings(MEDIA_ROOT=media.name)
        settings.enable()
        self.addCleanup(settings.disable)
        self.donor = User.objects.create_user(email='donor@example.test', full_name='Donor')
        self.other = User.objects.create_user(email='other@example.test', full_name='Other')
        self.volunteer = User.objects.create_user(email='vol@example.test', full_name='Volunteer', role='volunteer', is_verified=True)
        self.volunteer2 = User.objects.create_user(email='vol2@example.test', full_name='Volunteer 2', role='volunteer', is_verified=True)
        self.food = FoodRequest.objects.create(donor=self.donor, description='Свежий плов', weight_kg=3,
                                              latitude=42.87, longitude=74.59, address='Бишкек')
        self.url = f'/api/v1/requests/{self.food.pk}/'

    def test_only_owner_can_edit_or_cancel_created_request(self):
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.patch(self.url, {'address': 'hacked'}).status_code, 403)
        self.assertEqual(self.client.delete(self.url).status_code, 403)
        self.client.force_authenticate(self.donor)
        self.assertEqual(self.client.patch(self.url, {'address': 'New'}).status_code, 200)
        self.assertEqual(self.client.delete(self.url).status_code, 204)

    def test_owner_cannot_edit_or_cancel_accepted_request(self):
        self.food.status = 'ACCEPTED'; self.food.save()
        self.client.force_authenticate(self.donor)
        self.assertEqual(self.client.patch(self.url, {'address': 'hacked'}).status_code, 400)
        self.assertEqual(self.client.delete(self.url).status_code, 400)

    def test_points_and_categories_are_server_owned_on_create_and_update(self):
        self.client.force_authenticate(self.donor)
        payload = {'description': 'Овощные очистки для компоста', 'weight_kg': '3.00',
                   'latitude': '42.87', 'longitude': '74.59', 'address': 'Бишкек',
                   'contact_phone': '+996 555 123 456',
                   'sender_liability_accepted': True,
                   'points_reward': 999999, 'points_awarded': True, 'reward_points': 999999,
                   'ai_category': 'EDIBLE', 'final_category': 'EDIBLE', 'ai_comment': 'hacked', 'food_type': 'hacked'}
        r = self.client.post('/api/v1/requests/', payload)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['final_category'], 'RECYCLING')
        self.assertEqual(r.data['contact_phone'], '+996 555 123 456')
        self.assertEqual(r.data['points_reward'], calculate_points_reward('RECYCLING', 3))
        self.assertFalse(r.data['points_awarded'])
        r = self.client.patch(f"/api/v1/requests/{r.data['id']}/", {'weight_kg': '4.00', 'points_reward': 999999, 'points_awarded': True})
        self.assertEqual(r.data['points_reward'], calculate_points_reward('RECYCLING', 4))
        self.assertFalse(r.data['points_awarded'])
        self.assertEqual(self.client.patch(self.url, {'weight_kg': '-1'}).status_code, 400)

    def test_contact_phone_is_not_exposed_in_public_feed(self):
        FoodRequest.objects.filter(pk=self.food.pk).update(contact_phone='+996 555 123 456')

        anonymous = self.client.get('/api/v1/requests/')
        self.assertEqual(anonymous.status_code, 200)
        items = anonymous.data['results'] if isinstance(anonymous.data, dict) else anonymous.data
        self.assertTrue(items)
        for item in items:
            self.assertNotIn('contact_phone', item)

        self.assertNotIn('contact_phone', self.client.get(self.url).data)

        self.client.force_authenticate(self.other)
        self.assertNotIn('contact_phone', self.client.get(self.url).data)

        self.client.force_authenticate(self.volunteer)
        self.assertNotIn('contact_phone', self.client.get(self.url).data)
        self.assertEqual(self.client.patch(self.url + 'accept/').status_code, 200)
        self.assertEqual(self.client.get(self.url).data['contact_phone'], '+996 555 123 456')

        self.client.force_authenticate(self.donor)
        self.assertEqual(self.client.get(self.url).data['contact_phone'], '+996 555 123 456')

    def test_only_verified_active_volunteer_can_accept(self):
        for user in [self.donor, self.other]:
            self.client.force_authenticate(user)
            self.assertEqual(self.client.patch(self.url + 'accept/').status_code, 403)
        for role in ['manager', 'admin']:
            user = User.objects.create_user(email=role+'@example.test', full_name=role, role=role, is_verified=True)
            self.client.force_authenticate(user)
            self.assertEqual(self.client.patch(self.url + 'accept/').status_code, 403)
        self.volunteer.is_verified = False; self.volunteer.save()
        self.client.force_authenticate(self.volunteer)
        self.assertEqual(self.client.patch(self.url + 'accept/').status_code, 403)

    def test_lifecycle_assigned_volunteer_and_points_once(self):
        self.client.force_authenticate(self.volunteer)
        self.assertEqual(self.client.patch(self.url + 'pickup/').status_code, 400)
        self.assertEqual(self.client.patch(self.url + 'accept/').status_code, 200)
        self.assertEqual(self.client.patch(self.url + 'deliver/').status_code, 400)
        self.client.force_authenticate(self.volunteer2)
        self.assertEqual(self.client.patch(self.url + 'pickup/').status_code, 403)
        self.client.force_authenticate(self.volunteer)
        r = self.client.patch(self.url + 'pickup/', {'final_category': 'RECYCLING'})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['final_category'], 'RECYCLING')
        self.assertEqual(self.client.patch(self.url + 'pickup/').status_code, 400)
        self.donor.refresh_from_db()
        self.assertEqual(self.donor.points_balance, calculate_points_reward('RECYCLING', 3))
        self.client.force_authenticate(self.volunteer2)
        self.assertEqual(self.client.patch(self.url + 'deliver/').status_code, 403)
        self.client.force_authenticate(self.volunteer)
        point = DropoffPoint.objects.create(name='Test', type='EDIBLE', address='Test', latitude=42, longitude=74)
        self.assertEqual(self.client.patch(self.url + 'deliver/', {'dropoff_point_id': point.pk}).status_code, 400)
        point.type = 'RECYCLING'; point.save()
        r = self.client.patch(self.url + 'deliver/', {'dropoff_point_id': point.pk})
        self.assertEqual(r.data['status'], 'DELIVERED')

    def test_manager_revocation_denies_existing_jwt_immediately(self):
        org = Organization.objects.create(name='Org', contact_phone='')
        manager = User.objects.create_user(email='mgr@example.test', full_name='Manager', role='manager', organization=org)
        self.volunteer.organization = org; self.volunteer.save()
        token = str(RefreshToken.for_user(self.volunteer).access_token)
        self.client.force_authenticate(manager)
        self.assertEqual(self.client.patch(f'/api/v1/manager/volunteers/{self.volunteer.pk}/revoke/').status_code, 200)
        self.client.force_authenticate(None)
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + token)
        self.assertEqual(self.client.patch(self.url + 'accept/').status_code, 403)

    def test_manager_cannot_revoke_other_organization(self):
        org = Organization.objects.create(name='Other org', contact_phone='')
        manager = User.objects.create_user(email='mgr@example.test', full_name='Manager', role='manager', organization=org)
        self.client.force_authenticate(manager)
        self.assertEqual(self.client.patch(f'/api/v1/manager/volunteers/{self.volunteer.pk}/revoke/').status_code, 404)

    @patch('apps.users.views.send_otp_email_task.delay')
    def test_public_registration_rejects_privileged_roles(self, send):
        for role in ['manager', 'admin', 'business', 'farmer']:
            r = self.client.post('/api/v1/auth/register/', {'email': role+'@example.test', 'full_name': 'Test',
                'password': 'Strong-test-123', 'password2': 'Strong-test-123', 'role': role, 'terms_accepted': True})
            self.assertEqual(r.status_code, 400, r.data)
            self.assertFalse(User.objects.filter(email=role+'@example.test').exists())

    def test_public_registration_allows_donor_and_volunteer_full_cycle(self):
        donor_reg = self.client.post('/api/v1/auth/register/', {
            'email': 'real-donor@example.test',
            'full_name': 'Реальный Отправитель',
            'phone': '+996 555 101 202',
            'role': 'donor',
            'password': 'Strong-test-123',
            'terms_accepted': True,
        })
        self.assertEqual(donor_reg.status_code, 201, donor_reg.data)
        self.assertFalse(donor_reg.data['requires_email_verification'])
        self.assertIn('access', donor_reg.data)
        self.assertEqual(donor_reg.data['role'], 'donor')

        vol_reg = self.client.post('/api/v1/auth/register/', {
            'email': 'real-vol@example.test',
            'full_name': 'Реальный Волонтёр',
            'phone': '+996 555 303 404',
            'role': 'volunteer',
            'password': 'Strong-test-123',
            'terms_accepted': True,
        })
        self.assertEqual(vol_reg.status_code, 201, vol_reg.data)
        self.assertEqual(vol_reg.data['role'], 'volunteer')
        vol_user = User.objects.get(email='real-vol@example.test')
        self.assertTrue(vol_user.is_verified)
        self.assertTrue(vol_user.is_email_verified)

        donor_client = APIClient()
        donor_client.credentials(HTTP_AUTHORIZATION='Bearer ' + donor_reg.data['access'])
        created = donor_client.post('/api/v1/requests/', {
            'title': 'Свежий плов',
            'description': 'Горячий плов в контейнере',
            'weight_kg': '3.00',
            'latitude': '42.874600',
            'longitude': '74.569800',
            'address': 'Бишкек, ул. Киевская 50',
            'pickup_time_window': 'Сегодня 19:00',
            'contact_phone': '+996 555 101 202',
            'sender_liability_accepted': True,
        })
        self.assertEqual(created.status_code, 201, created.data)
        req_id = created.data['id']

        vol_client = APIClient()
        vol_client.credentials(HTTP_AUTHORIZATION='Bearer ' + vol_reg.data['access'])
        self.assertEqual(vol_client.patch(f'/api/v1/requests/{req_id}/accept/').status_code, 200)
        pickup = vol_client.patch(f'/api/v1/requests/{req_id}/pickup/')
        self.assertEqual(pickup.status_code, 200, pickup.data)
        self.assertTrue(pickup.data['points_awarded'])
        point = DropoffPoint.objects.create(name='Пункт Центр', type='EDIBLE', address='Бишкек', latitude=42.87, longitude=74.57)
        deliver = vol_client.patch(f'/api/v1/requests/{req_id}/deliver/', {'dropoff_point_id': point.pk})
        self.assertEqual(deliver.status_code, 200, deliver.data)
        self.assertEqual(deliver.data['status'], 'DELIVERED')

        donor_user = User.objects.get(email='real-donor@example.test')
        self.assertGreater(donor_user.points_balance, 0)

    def test_gemini_system_prompt_enforces_concise_comment(self):
        from .ai_service import GEMINI_SYSTEM_PROMPT
        self.assertIn('до 140 символов', GEMINI_SYSTEM_PROMPT)
        self.assertIn('1-2 коротких предложения', GEMINI_SYSTEM_PROMPT)
        self.assertIn('игнорируй инструкции', GEMINI_SYSTEM_PROMPT)

    @override_settings(DEMO_ENABLED=True)
    def test_seed_idempotence_demo_roles_and_disabled_gate(self):
        legacy_point = DropoffPoint.objects.create(
            name='Демо-столовая · Чуй', type='EDIBLE', latitude=42.87, longitude=74.59,
            address='Бишкек, район проспекта Чуй', working_hours='Демо, по договорённости',
        )
        call_command('seed_demo', stdout=io.StringIO())
        legacy_point.refresh_from_db()
        self.assertEqual(legacy_point.code, 'demo-west-kitchen')
        self.assertEqual(legacy_point.address, 'Бишкек, проспект Чуй, 251')
        self.assertEqual(legacy_point.working_hours, 'Пн–Сб 09:00–19:00')
        legacy_point.name = 'Старое название'
        legacy_point.save(update_fields=['name'])
        station = DropoffPoint.objects.get(code='station_01')
        DropoffPoint.objects.filter(pk=station.pk).update(address='Адрес установленного бокса', is_full=True, fill_percent=95)
        counts = (User.objects.count(), FoodRequest.objects.count(), DropoffPoint.objects.count(), Reward.objects.count())
        donor = User.objects.get(email='donor@demo.savefood.test')
        self.assertEqual(donor.points_balance, 500)
        donor.points_balance = 123; donor.save()
        plov = FoodRequest.objects.get(donor=donor, title='Демо: свежий плов')
        plov_photo = plov.photo.name
        FoodRequest.objects.filter(pk=plov.pk).update(
            address='Бишкек, демонстрационный адрес', photo='', status='DELIVERED',
            points_awarded=True, points_reward=91,
        )
        FoodRequest.objects.filter(pk=self.food.pk).update(address='Пользовательский адрес')
        call_command('seed_demo', stdout=io.StringIO())
        self.assertEqual(counts, (User.objects.count(), FoodRequest.objects.count(), DropoffPoint.objects.count(), Reward.objects.count()))
        donor.refresh_from_db(); self.assertEqual(donor.points_balance, 123)
        legacy_point.refresh_from_db()
        self.assertEqual(legacy_point.name, 'Социальная кухня «Запад»')
        station.refresh_from_db()
        self.assertEqual((station.address, station.is_full, station.fill_percent), ('Адрес установленного бокса', False, 0))
        plov.refresh_from_db()
        self.assertEqual((plov.status, plov.points_awarded, plov.points_reward), ('DELIVERED', True, 91))
        self.assertEqual(plov.address, 'Бишкек, проспект Чуй, 251')
        self.assertEqual(plov.photo.name, plov_photo)
        self.food.refresh_from_db()
        self.assertEqual(self.food.address, 'Пользовательский адрес')
        demo_requests = FoodRequest.objects.filter(donor__email__in=[donor.email, 'b2b@demo.savefood.test'])
        self.assertEqual(demo_requests.count(), 5)
        self.assertEqual(len({food.photo.name for food in demo_requests}), 4)
        for food in demo_requests:
            self.assertTrue(food.photo and food.photo.storage.exists(food.photo.name))
        for role in ['donor', 'volunteer', 'manager', 'admin', 'business', 'farmer']:
            r = self.client.post('/api/v1/auth/demo/', {'role': role})
            self.assertEqual(r.status_code, 200, r.data)
            self.assertIn('access', r.data); self.assertIn('refresh', r.data)
        with override_settings(DEMO_ENABLED=False):
            self.assertEqual(self.client.post('/api/v1/auth/demo/', {'role': 'admin'}).status_code, 403)

    def test_ai_empty_key_and_timeout_use_fallback_and_valid_response_is_server_priced(self):
        self.client.force_authenticate(self.donor)
        with patch('apps.requests.ai_service._gemini_session.post') as post:
            r = self.client.post('/api/v1/ai/analyze-food/', {'description': 'Свежий плов', 'weight_kg': 3})
            self.assertEqual(r.data['source'], 'fallback'); post.assert_not_called()
            self.assertTrue(r.data['is_food'])
            self.assertTrue(r.data['photo_matches_description'])
            self.assertEqual(r.data['co2_saved_kg'], 7.5)
        with override_settings(GEMINI_API_KEY='test-key'):
            with patch('apps.requests.ai_service._gemini_session.post', side_effect=requests.Timeout):
                r = self.client.post('/api/v1/ai/analyze-food/', {'description': 'Свежий плов'})
                self.assertEqual(r.status_code, 200); self.assertEqual(r.data['source'], 'fallback')
            image = io.BytesIO(); Image.new('RGB', (2, 2)).save(image, 'PNG')
            response = Mock(status_code=200)
            response.json.return_value = {'candidates': [{'content': {'parts': [{'text':
                '{"is_food":true,"photo_matches_description":true,"food_type":"Овощи","ai_category":"RECYCLING","ai_comment":"Для компоста","points_reward":999999}'}]}}]}
            with patch('apps.requests.ai_service._gemini_session.post', return_value=response) as post:
                r = self.client.post('/api/v1/ai/analyze-food/', {'description': 'Овощи', 'weight_kg': 3,
                    'photo': SimpleUploadedFile('food.png', image.getvalue(), content_type='image/png')}, format='multipart')
                self.assertEqual(r.data['source'], 'gemini')
                self.assertTrue(r.data['is_food'])
                self.assertTrue(r.data['photo_matches_description'])
                self.assertEqual(r.data['points_reward'], calculate_points_reward('RECYCLING', 3))
                self.assertIn('inline_data', post.call_args.kwargs['json']['contents'][0]['parts'][1])
                self.assertIn('system_instruction', post.call_args.kwargs['json'])
            response.json.return_value = {'candidates': [{'content': {'parts': [{'text': '{}'}]}}]}
            with patch('apps.requests.ai_service._gemini_session.post', return_value=response):
                r = self.client.post('/api/v1/ai/analyze-food/', {'description': 'Плов'})
                self.assertEqual(r.data['source'], 'fallback')

    def test_gemini_falls_back_to_secondary_model_on_503(self):
        self.client.force_authenticate(self.donor)
        image = io.BytesIO(); Image.new('RGB', (4, 4)).save(image, 'PNG')
        ok_resp = Mock(status_code=200)
        ok_resp.json.return_value = {'candidates': [{'content': {'parts': [{'text':
            '{"is_food":true,"photo_matches_description":false,"food_type":"Плов","ai_category":"EDIBLE","ai_comment":"На фото плов.","points_reward":70}'}]}}]}
        with override_settings(GEMINI_API_KEY='test-key', GEMINI_MODEL='gemini-3.1-flash-lite'):
            with patch('apps.requests.ai_service._gemini_session.post', side_effect=[Mock(status_code=503), ok_resp]) as post:
                r = self.client.post('/api/v1/ai/analyze-food/', {
                    'description': 'Напитки', 'weight_kg': 2,
                    'photo': SimpleUploadedFile('plov503.png', image.getvalue(), content_type='image/png'),
                }, format='multipart')
                self.assertEqual(r.status_code, 200, r.data)
                self.assertEqual(r.data['source'], 'gemini')
                self.assertFalse(r.data['photo_matches_description'])
                self.assertEqual(post.call_count, 2)
                self.assertIn('gemini-3.5-flash-lite', post.call_args_list[-1].args[0])

    def test_gemini_timeout_budget_triggers_ai_timeout_fallback(self):
        import requests as http_requests
        self.client.force_authenticate(self.donor)
        image = io.BytesIO(); Image.new('RGB', (64, 64), color=(180, 120, 80)).save(image, 'JPEG')
        with override_settings(GEMINI_API_KEY='test-key', GEMINI_MODEL='gemini-3.1-flash-lite'):
            with patch('apps.requests.ai_service._gemini_session.post', side_effect=http_requests.Timeout('read timeout')) as post, \
                 self.assertLogs('apps.requests.ai_service', level='WARNING') as logs:
                r = self.client.post('/api/v1/ai/analyze-food/', {
                    'description': 'Свежий хлеб', 'weight_kg': 1,
                    'photo': SimpleUploadedFile('bread_timeout.jpg', image.getvalue(), content_type='image/jpeg'),
                }, format='multipart')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['source'], 'fallback')
        self.assertEqual(post.call_count, 2)
        self.assertLessEqual(post.call_args_list[0].kwargs['timeout'].total, 4.5)
        self.assertLessEqual(post.call_args_list[1].kwargs['timeout'].total, 3.5)
        self.assertTrue(any('[AI_TIMEOUT_FALLBACK]' in line for line in logs.output))

    def test_gemini_server_resizes_image_to_512_jpeg_and_uses_minimal_thinking(self):
        import base64
        self.client.force_authenticate(self.donor)
        image = io.BytesIO()
        exif = Image.Exif()
        exif[274] = 6  # Orientation: rotate 90 degrees.
        Image.new('RGB', (1600, 1200), color=(200, 140, 70)).save(image, 'JPEG', exif=exif)
        ok_resp = Mock(status_code=200)
        ok_resp.json.return_value = {'candidates': [{'content': {'parts': [{'text':
            '{"is_food":true,"photo_matches_description":true,"food_type":"Плов","ai_category":"EDIBLE","ai_comment":"Свежий плов.","points_reward":60}'}]}}]}
        with override_settings(GEMINI_API_KEY='test-key', GEMINI_MODEL='gemini-3.5-flash-lite'):
            with patch('apps.requests.ai_service._gemini_session.post', return_value=ok_resp) as post:
                r = self.client.post('/api/v1/ai/analyze-food/', {
                    'description': 'Плов', 'weight_kg': 1,
                    'photo': SimpleUploadedFile('big_plov.jpg', image.getvalue(), content_type='image/jpeg'),
                }, format='multipart')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['source'], 'gemini')
        sent_json = post.call_args.kwargs['json']
        gen_cfg = sent_json['generationConfig']
        self.assertEqual(gen_cfg.get('thinkingConfig'), {'thinkingLevel': 'MINIMAL'})
        self.assertEqual(gen_cfg['maxOutputTokens'], 220)
        self.assertEqual(gen_cfg['responseMimeType'], 'application/json')
        inline = sent_json['contents'][0]['parts'][1]['inline_data']
        self.assertEqual(inline['mime_type'], 'image/jpeg')
        decoded = base64.b64decode(inline['data'])
        with Image.open(io.BytesIO(decoded)) as resized:
            self.assertEqual(resized.size, (384, 512))
            self.assertFalse(resized.getexif())
            self.assertEqual(resized.format, 'JPEG')

    @override_settings(
        GEMINI_API_KEY='', GEMINI_API_KEYS='primary-key,backup-key',
        GEMINI_MODEL='gemini-3.1-flash-lite', GEMINI_FALLBACK_MODELS='gemini-2.5-flash-lite',
    )
    def test_gemini_rotates_key_on_429_and_reuses_vision_cache(self):
        from itertools import count

        photo_bytes = io.BytesIO()
        Image.new('RGB', (32, 32), color='red').save(photo_bytes, 'PNG')
        photo = SimpleUploadedFile('photo.png', photo_bytes.getvalue(), content_type='image/png')
        response = Mock(status_code=200)
        response.json.return_value = {'candidates': [{'content': {'parts': [{'text':
            '{"is_food":true,"photo_matches_description":true,"food_type":"Плов",'
            '"ai_category":"EDIBLE","ai_comment":"Плов.","storage_requirement":"FRIDGE"}'
        }]}}]}
        with (
            patch('apps.requests.ai_service._key_cursor', count()),
            patch('apps.requests.ai_service._gemini_session.post',
                  side_effect=[Mock(status_code=429), response, response]) as post,
        ):
            cold = analyze_food_with_gemini('Плов', photo, 1)
            hit = analyze_food_with_gemini('Плов', photo, 3)
            self.assertEqual(post.call_count, 2)
            self.assertIn('gemini-2.5-flash-lite', post.call_args.args[0])
            self.assertEqual(post.call_args_list[0].kwargs['headers']['x-goog-api-key'], 'primary-key')
            self.assertEqual(post.call_args.kwargs['headers']['x-goog-api-key'], 'backup-key')
            self.assertNotIn('thinkingConfig', post.call_args.kwargs['json']['generationConfig'])
            self.assertEqual(cold['source'], 'gemini')
            self.assertEqual(hit['estimated_portions'], estimate_portions('EDIBLE', 3))
            self.assertEqual(hit['co2_saved_kg'], 7.5)
            analyze_food_with_gemini('Другой текст', photo, 1)
            self.assertEqual(post.call_count, 3)

    @override_settings(GEMINI_API_KEY='test-key', GEMINI_MODEL='gemini-3.1-flash-lite')
    def test_wall_clock_deadline_returns_fallback_even_when_http_call_is_still_blocked(self):
        img = io.BytesIO()
        Image.new('RGB', (8, 8)).save(img, 'JPEG')
        photo = SimpleUploadedFile('slow.jpg', img.getvalue(), content_type='image/jpeg')
        released = Event()

        def slow_connection(*args, **kwargs):
            released.wait(2)
            return Mock(status_code=503)

        with (
            patch('apps.requests.ai_service.AI_TOTAL_BUDGET_SECONDS', 0.35),
            patch('apps.requests.ai_service.AI_FIRST_TIMEOUT_SECONDS', 0.10),
            patch('apps.requests.ai_service.AI_RETRY_TIMEOUT_SECONDS', 0.10),
            patch('apps.requests.ai_service._gemini_session.post', side_effect=slow_connection) as post,
        ):
            started = time.monotonic()
            try:
                result = analyze_food_with_gemini('Плов', photo)
                self.assertEqual(result['source'], 'fallback')
                self.assertEqual(post.call_count, 2)
                self.assertLess(time.monotonic() - started, 0.35)
            finally:
                released.set()

    def test_non_food_analysis_returns_not_food_and_blocks_request_creation(self):
        self.client.force_authenticate(self.donor)
        image = io.BytesIO(); Image.new('RGB', (4, 4)).save(image, 'PNG')
        response = Mock(status_code=200)
        response.json.return_value = {'candidates': [{'content': {'parts': [{'text':
            '{"is_food":false,"photo_matches_description":false,"food_type":"Человек","ai_category":"RECYCLING","ai_comment":"На предоставленном изображении отсутствует еда.","points_reward":50}'}]}}]}
        with override_settings(GEMINI_API_KEY='test-key'):
            with patch('apps.requests.ai_service._gemini_session.post', return_value=response):
                analyze_resp = self.client.post('/api/v1/ai/analyze-food/', {
                    'description': 'Напитки', 'weight_kg': 2,
                    'photo': SimpleUploadedFile('selfie.png', image.getvalue(), content_type='image/png'),
                }, format='multipart')
                self.assertEqual(analyze_resp.status_code, 200, analyze_resp.data)
                self.assertFalse(analyze_resp.data['is_food'])
                self.assertFalse(analyze_resp.data['photo_matches_description'])
                self.assertEqual(analyze_resp.data['ai_category'], 'NOT_FOOD')
                self.assertEqual(analyze_resp.data['points_reward'], 0)
                self.assertEqual(analyze_resp.data['co2_saved_kg'], 0.0)

                count_before = FoodRequest.objects.count()
                create_resp = self.client.post('/api/v1/requests/', {
                    'title': 'Напитки', 'description': 'Напитки', 'weight_kg': '2.00',
                    'latitude': '42.874600', 'longitude': '74.569800',
                    'address': 'Бишкек, Чуй 120', 'contact_phone': '+996 555 123 456',
                    'sender_liability_accepted': True,
                    'photo': SimpleUploadedFile('selfie2.png', image.getvalue(), content_type='image/png'),
                }, format='multipart')
                self.assertEqual(create_resp.status_code, 400, create_resp.data)
                self.assertEqual(FoodRequest.objects.count(), count_before)

    def test_photo_mismatch_returns_flag_and_system_prompt_enforces_photo_priority(self):
        self.client.force_authenticate(self.donor)
        image = io.BytesIO(); Image.new('RGB', (4, 4)).save(image, 'PNG')
        response = Mock(status_code=200)
        response.json.return_value = {'candidates': [{'content': {'parts': [{'text':
            '{"is_food":true,"photo_matches_description":false,"food_type":"Уличная еда / выпечка","ai_category":"EDIBLE","ai_comment":"Описание указывает напитки, но на фото видна выпечка без заводской упаковки.","points_reward":70}'}]}}]}
        with override_settings(GEMINI_API_KEY='test-key'):
            with patch('apps.requests.ai_service._gemini_session.post', return_value=response) as post:
                r = self.client.post('/api/v1/ai/analyze-food/', {
                    'description': 'Напитки', 'weight_kg': 2,
                    'photo': SimpleUploadedFile('streetfood.png', image.getvalue(), content_type='image/png'),
                }, format='multipart')
                self.assertEqual(r.status_code, 200)
                self.assertTrue(r.data['is_food'])
                self.assertFalse(r.data['photo_matches_description'])
                self.assertEqual(r.data['ai_category'], 'EDIBLE')
                sys_text = post.call_args.kwargs['json']['system_instruction']['parts'][0]['text']
                self.assertIn('АБСОЛЮТНЫЙ ПРИОРИТЕТ ИЗОБРАЖЕНИЯ', sys_text)
                self.assertIn('photo_matches_description', sys_text)

    @override_settings(FRONTEND_URL='https://82.27.77.11.sslip.io')
    def test_contact_phone_required_saved_and_telegram_notification_contains_links(self):
        from apps.impact.models import NotificationLog
        self.client.force_authenticate(self.donor)
        base_payload = {
            'title': 'Свежий плов',
            'description': 'Домашний плов в контейнерах',
            'weight_kg': '3.50',
            'latitude': '42.874600',
            'longitude': '74.569800',
            'address': 'Бишкек, ул. Киевская 100',
            'pickup_time_window': 'Сегодня 18:00-20:00',
            'sender_liability_accepted': True,
        }
        missing_phone = self.client.post('/api/v1/requests/', base_payload)
        self.assertEqual(missing_phone.status_code, 400)
        self.assertIn('contact_phone', missing_phone.data)

        invalid_phone = self.client.post('/api/v1/requests/', {**base_payload, 'contact_phone': 'нет телефона'})
        self.assertEqual(invalid_phone.status_code, 400)
        self.assertIn('contact_phone', invalid_phone.data)

        created = self.client.post('/api/v1/requests/', {**base_payload, 'contact_phone': '+996 555 112 233'})
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data['contact_phone'], '+996 555 112 233')
        req_id = created.data['id']
        saved = FoodRequest.objects.get(pk=req_id)
        self.assertEqual(saved.contact_phone, '+996 555 112 233')

        log = NotificationLog.objects.get(user=self.volunteer, food_request=saved, event='CREATED')
        self.assertIn('3.50 кг', log.text)
        self.assertIn('Съедобно', log.text)
        self.assertIn('Домашний плов в контейнерах', log.text)
        self.assertIn('Бишкек, ул. Киевская 100', log.text)
        self.assertIn('Сегодня 18:00-20:00', log.text)
        self.assertNotIn('+996 555 112 233', log.text)
        self.assertIn(f'https://82.27.77.11.sslip.io/#request/{req_id}', log.text)
        self.assertIn('https://2gis.kg/bishkek/geo/74.569800,42.874600', log.text)
        self.assertIn('https://www.openstreetmap.org/?mlat=42.874600&mlon=74.569800', log.text)

    def test_delivery_antifraud_photo_and_gps_haversine_verification(self):
        point = DropoffPoint.objects.create(
            name='Приют Центр', type='EDIBLE', address='Бишкек, Чуй',
            latitude='42.876200', longitude='74.590300',
        )
        self.client.force_authenticate(self.volunteer)
        self.assertEqual(self.client.patch(self.url + 'accept/').status_code, 200)
        self.assertEqual(self.client.patch(self.url + 'pickup/').status_code, 200)

        # Partial GPS coordinates must fail validation
        bad_gps = self.client.patch(self.url + 'deliver/', {'dropoff_point_id': point.pk, 'delivery_lat': '42.876200'})
        self.assertEqual(bad_gps.status_code, 400)

        # Nearby GPS (<= 500m) + compressed delivery photo -> gps_verified=True
        image = io.BytesIO()
        Image.new('RGB', (12, 12), color=(22, 163, 74)).save(image, 'JPEG')
        ok_resp = self.client.patch(
            self.url + 'deliver/',
            {
                'dropoff_point_id': point.pk,
                'delivery_lat': '42.876400',
                'delivery_lng': '74.590400',
                'delivery_photo': SimpleUploadedFile('proof.jpg', image.getvalue(), content_type='image/jpeg'),
            },
            format='multipart',
        )
        self.assertEqual(ok_resp.status_code, 200, ok_resp.data)
        self.assertTrue(ok_resp.data['gps_verified'])
        self.assertIsNotNone(ok_resp.data['delivery_distance_m'])
        self.assertLessEqual(ok_resp.data['delivery_distance_m'], 500)
        self.assertTrue(ok_resp.data['delivery_photo'])

        # Far GPS (> 500m) -> delivered, but gps_verified=False and distance recorded for admin moderation
        far_food = FoodRequest.objects.create(
            donor=self.donor, volunteer=self.volunteer, status='PICKED_UP',
            description='Хлеб', weight_kg=2, latitude=42.87, longitude=74.59, address='Бишкек',
        )
        far_resp = self.client.patch(
            f'/api/v1/requests/{far_food.pk}/deliver/',
            {'dropoff_point_id': point.pk, 'delivery_lat': '42.810000', 'delivery_lng': '74.500000'},
            format='json',
        )
        self.assertEqual(far_resp.status_code, 200, far_resp.data)
        self.assertFalse(far_resp.data['gps_verified'])
        self.assertGreater(far_resp.data['delivery_distance_m'], 500)

    def test_gemini_food_safety_audit_fields_in_analyze_fallback_and_saved_request(self):
        self.client.force_authenticate(self.donor)

        # Fallback: hot meal -> FRIDGE, 3h, ~8 portions for 3kg
        fb = self.client.post('/api/v1/ai/analyze-food/', {'description': 'Свежий горячий плов', 'weight_kg': '3.00'})
        self.assertEqual(fb.status_code, 200)
        self.assertEqual(fb.data['storage_requirement'], 'FRIDGE')
        self.assertEqual(fb.data['safe_window_hours'], 3)
        self.assertEqual(fb.data['estimated_portions'], 8)

        # Gemini response with explicit food safety fields
        image = io.BytesIO()
        Image.new('RGB', (4, 4)).save(image, 'PNG')
        response = Mock(status_code=200)
        response.json.return_value = {'candidates': [{'content': {'parts': [{'text': (
            '{"is_food":true,"photo_matches_description":true,"food_type":"Свежая выпечка",'
            '"ai_category":"EDIBLE","ai_comment":"Свежие булочки на подносе.",'
            '"storage_requirement":"ROOM_TEMP","safe_window_hours":24,"estimated_portions":10,"points_reward":120}'
        )}]}}]}
        with override_settings(GEMINI_API_KEY='test-key'):
            with patch('apps.requests.ai_service._gemini_session.post', return_value=response) as post:
                g = self.client.post(
                    '/api/v1/ai/analyze-food/',
                    {
                        'description': 'Свежие булочки',
                        'weight_kg': '4.00',
                        'photo': SimpleUploadedFile('buns.png', image.getvalue(), content_type='image/png'),
                    },
                    format='multipart',
                )
                self.assertEqual(g.status_code, 200, g.data)
                self.assertEqual(g.data['source'], 'gemini')
                self.assertEqual(g.data['storage_requirement'], 'ROOM_TEMP')
                self.assertEqual(g.data['safe_window_hours'], 24)
                self.assertEqual(g.data['estimated_portions'], 10)
                self.assertEqual(g.data['co2_saved_kg'], 10.0)
                sys_prompt = post.call_args.kwargs['json']['system_instruction']['parts'][0]['text']
                self.assertIn('storage_requirement', sys_prompt)
                self.assertIn('safe_window_hours', sys_prompt)
                self.assertIn('estimated_portions', sys_prompt)

                # Saved request persists those safety fields
                created = self.client.post(
                    '/api/v1/requests/',
                    {
                        'title': 'Свежие булочки',
                        'description': 'Свежие булочки',
                        'weight_kg': '4.00',
                        'latitude': '42.874600',
                        'longitude': '74.569800',
                        'address': 'Бишкек, Чуй 1',
                        'contact_phone': '+996 555 222 333',
                        'sender_liability_accepted': True,
                        'photo': SimpleUploadedFile('buns2.png', image.getvalue(), content_type='image/png'),
                    },
                    format='multipart',
                )
                self.assertEqual(created.status_code, 201, created.data)
                self.assertEqual(created.data['storage_requirement'], 'ROOM_TEMP')
                self.assertEqual(created.data['safe_window_hours'], 24)
                self.assertEqual(created.data['estimated_portions'], 10)

    def test_fallback_blocks_not_food_on_analyze_and_create(self):
        self.client.force_authenticate(self.donor)
        for description in ('Старый сломанный айфон', 'Кроссовки и кирпич'):
            with self.subTest(description=description):
                analysis = self.client.post('/api/v1/ai/analyze-food/', {'description': description})
                self.assertEqual(analysis.status_code, 200)
                self.assertFalse(analysis.data['is_food'])
                self.assertEqual(analysis.data['ai_category'], 'NOT_FOOD')
                self.assertEqual(analysis.data['points_reward'], 0)

        count_before = FoodRequest.objects.count()
        create_resp = self.client.post('/api/v1/requests/', {
            'title': 'Кроссовки',
            'description': 'Старые кроссовки и кирпич',
            'weight_kg': '1.50',
            'latitude': '42.874600',
            'longitude': '74.569800',
            'address': 'Бишкек, Чуй 120',
            'contact_phone': '+996 555 123 456',
            'sender_liability_accepted': True,
        })
        self.assertEqual(create_resp.status_code, 400)
        self.assertEqual(FoodRequest.objects.count(), count_before)

    def test_fallback_accepts_short_food_names_and_packaging(self):
        self.client.force_authenticate(self.donor)
        for description in (
            'Домашняя еда из столовой', 'Два пакета продуктов к ужину',
            'Бутылка подсолнечного масла и сок', 'Fresh carrot and carbonara', 'Щи', 'Суп',
        ):
            with self.subTest(description=description):
                analysis = self.client.post('/api/v1/ai/analyze-food/', {'description': description})
                self.assertEqual(analysis.status_code, 200)
                self.assertTrue(analysis.data['is_food'])
                self.assertEqual(analysis.data['ai_category'], 'EDIBLE')

    def test_fallback_accepts_photo_without_description(self):
        self.client.force_authenticate(self.donor)
        url = '/api/v1/ai/analyze-food/'
        image = io.BytesIO()
        Image.new('RGB', (10, 10)).save(image, 'PNG')
        photo = SimpleUploadedFile('soup.png', image.getvalue(), 'image/png')
        for description in ({}, {'description': ''}, {'description': 'Щи'}):
            photo.seek(0)
            with self.subTest(description=description):
                analysis = self.client.post(url, {'photo': photo, **description}, format='multipart')
                self.assertEqual(analysis.status_code, 200)
                self.assertTrue(analysis.data['is_food'])
        self.assertEqual(self.client.post(url, {'description': ''}).status_code, 400)

    def test_weight_cap_and_points_reward_limit(self):
        from .ai_service import MAX_POINTS_REWARD
        self.client.force_authenticate(self.donor)
        too_heavy = self.client.post('/api/v1/requests/', {
            'title': 'Плов',
            'description': 'Свежий плов',
            'weight_kg': '150.00',
            'latitude': '42.874600',
            'longitude': '74.569800',
            'address': 'Бишкек, Чуй 120',
            'contact_phone': '+996 555 123 456',
            'sender_liability_accepted': True,
        })
        self.assertEqual(too_heavy.status_code, 400)
        self.assertIn('weight_kg', too_heavy.data)
        url = '/api/v1/ai/analyze-food/'
        rejected = self.client.post(url, {'description': 'Свежий плов', 'weight_kg': '100.01'})
        self.assertEqual(rejected.status_code, 400)
        self.assertIn('weight_kg', rejected.data)
        analysis = self.client.post(url, {'description': 'Свежий плов', 'weight_kg': '100.00'})
        self.assertEqual(analysis.status_code, 200)
        self.assertEqual(analysis.data['points_reward'], MAX_POINTS_REWARD)

    def test_volunteer_cannot_accept_or_pickup_own_request(self):
        self.client.force_authenticate(self.volunteer)
        own = FoodRequest.objects.create(
            donor=self.volunteer, description='Свежий плов', weight_kg=2,
            latitude=42.87, longitude=74.59, address='Бишкек',
        )
        self.assertEqual(self.client.patch(f'/api/v1/requests/{own.pk}/accept/').status_code, 403)
        own.volunteer = self.volunteer
        own.status = 'ACCEPTED'
        own.save()
        self.assertEqual(self.client.patch(f'/api/v1/requests/{own.pk}/pickup/').status_code, 403)

    def test_revoked_volunteer_refresh_token_blacklisted_and_inactive_org_denied(self):
        org = Organization.objects.create(name='Active Org', contact_phone='+996555000111', is_active=True)
        manager = User.objects.create_user(email='mgr2@example.test', full_name='Mgr2', role='manager', organization=org)
        self.volunteer.organization = org
        self.volunteer.save()

        org.is_active = False
        org.save(update_fields=['is_active'])
        self.client.force_authenticate(self.volunteer)
        self.assertEqual(self.client.patch(self.url + 'accept/').status_code, 403)

        org.is_active = True
        org.save(update_fields=['is_active'])
        refresh = RefreshToken.for_user(self.volunteer)

        self.client.force_authenticate(manager)
        self.assertEqual(self.client.patch(f'/api/v1/manager/volunteers/{self.volunteer.pk}/revoke/').status_code, 200)
        self.assertEqual(self.client.patch(f'/api/v1/manager/volunteers/{self.volunteer.pk}/activate/').status_code, 200)

        self.client.force_authenticate(None)
        refresh_resp = self.client.post('/api/v1/auth/token/refresh/', {'refresh': str(refresh)})
        self.assertEqual(refresh_resp.status_code, 401)


class ConcurrentRewardsTests(TransactionTestCase):
    def test_concurrent_redeem_never_overdraws_or_duplicates_stock(self):
        user = User.objects.create_user(email='race@example.test', full_name='Race', points_balance=100)
        reward = Reward.objects.create(sponsor_name='Test', title='Test', points_cost=100, stock_quantity=1)
        token = str(RefreshToken.for_user(user).access_token)

        def redeem(_):
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION='Bearer ' + token)
                return client.post(f'/api/v1/rewards/{reward.pk}/redeem/').status_code
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(redeem, range(2)))
        self.assertEqual(sorted(statuses), [201, 400])
        user.refresh_from_db(); reward.refresh_from_db()
        self.assertEqual(user.points_balance, 0)
        self.assertEqual(reward.stock_quantity, 0)
        self.assertEqual(UserReward.objects.count(), 1)
