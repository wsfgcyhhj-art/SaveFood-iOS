import io
import tempfile
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch, Mock

import requests
from PIL import Image
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import close_old_connections
from django.test import TransactionTestCase, override_settings
from rest_framework.test import APITestCase, APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.dropoff_points.models import DropoffPoint
from apps.organizations.models import Organization
from apps.rewards.models import Reward, UserReward
from .ai_service import calculate_points_reward
from .models import FoodRequest

User = get_user_model()


@override_settings(GEMINI_API_KEY='', CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class RequestPermissionsTests(APITestCase):
    def setUp(self):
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
                   'points_reward': 999999, 'points_awarded': True, 'reward_points': 999999,
                   'ai_category': 'EDIBLE', 'final_category': 'EDIBLE', 'ai_comment': 'hacked', 'food_type': 'hacked'}
        r = self.client.post('/api/v1/requests/', payload)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['final_category'], 'RECYCLING')
        self.assertEqual(r.data['points_reward'], calculate_points_reward('RECYCLING', 3))
        self.assertFalse(r.data['points_awarded'])
        r = self.client.patch(f"/api/v1/requests/{r.data['id']}/", {'weight_kg': '4.00', 'points_reward': 999999, 'points_awarded': True})
        self.assertEqual(r.data['points_reward'], calculate_points_reward('RECYCLING', 4))
        self.assertFalse(r.data['points_awarded'])
        self.assertEqual(self.client.patch(self.url, {'weight_kg': '-1'}).status_code, 400)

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
        for role in ['volunteer', 'admin']:
            r = self.client.post('/api/v1/auth/register/', {'email': role+'@example.test', 'full_name': 'Test',
                'password': 'Strong-test-123', 'password2': 'Strong-test-123', 'role': role})
            self.assertEqual(r.status_code, 400, r.data)
            self.assertFalse(User.objects.filter(email=role+'@example.test').exists())

    @override_settings(DEMO_ENABLED=True)
    def test_seed_idempotence_demo_roles_and_disabled_gate(self):
        call_command('seed_demo', stdout=io.StringIO())
        counts = (User.objects.count(), FoodRequest.objects.count(), DropoffPoint.objects.count(), Reward.objects.count())
        donor = User.objects.get(email='donor@demo.savefood.test')
        self.assertEqual(donor.points_balance, 500)
        donor.points_balance = 123; donor.save()
        call_command('seed_demo', stdout=io.StringIO())
        self.assertEqual(counts, (User.objects.count(), FoodRequest.objects.count(), DropoffPoint.objects.count(), Reward.objects.count()))
        donor.refresh_from_db(); self.assertEqual(donor.points_balance, 123)
        for role in ['donor', 'volunteer', 'manager', 'admin', 'business', 'farmer']:
            r = self.client.post('/api/v1/auth/demo/', {'role': role})
            self.assertEqual(r.status_code, 200, r.data)
            self.assertIn('access', r.data); self.assertIn('refresh', r.data)
        with override_settings(DEMO_ENABLED=False):
            self.assertEqual(self.client.post('/api/v1/auth/demo/', {'role': 'admin'}).status_code, 403)

    def test_ai_empty_key_and_timeout_use_fallback_and_valid_response_is_server_priced(self):
        self.client.force_authenticate(self.donor)
        with patch('apps.requests.ai_service.requests.post') as post:
            r = self.client.post('/api/v1/ai/analyze-food/', {'description': 'Свежий плов', 'weight_kg': 3})
            self.assertEqual(r.data['source'], 'fallback'); post.assert_not_called()
        with override_settings(GEMINI_API_KEY='test-key'):
            with patch('apps.requests.ai_service.requests.post', side_effect=requests.Timeout):
                r = self.client.post('/api/v1/ai/analyze-food/', {'description': 'Свежий плов'})
                self.assertEqual(r.status_code, 200); self.assertEqual(r.data['source'], 'fallback')
            image = io.BytesIO(); Image.new('RGB', (2, 2)).save(image, 'PNG')
            response = Mock()
            response.json.return_value = {'candidates': [{'content': {'parts': [{'text':
                '{"food_type":"Овощи","ai_category":"RECYCLING","ai_comment":"Для компоста","points_reward":999999}'}]}}]}
            with patch('apps.requests.ai_service.requests.post', return_value=response) as post:
                r = self.client.post('/api/v1/ai/analyze-food/', {'description': 'Овощи', 'weight_kg': 3,
                    'photo': SimpleUploadedFile('food.png', image.getvalue(), content_type='image/png')}, format='multipart')
                self.assertEqual(r.data['source'], 'gemini')
                self.assertEqual(r.data['points_reward'], calculate_points_reward('RECYCLING', 3))
                self.assertIn('inline_data', post.call_args.kwargs['json']['contents'][0]['parts'][1])
            response.json.return_value = {'candidates': [{'content': {'parts': [{'text': '{}'}]}}]}
            with patch('apps.requests.ai_service.requests.post', return_value=response):
                r = self.client.post('/api/v1/ai/analyze-food/', {'description': 'Плов'})
                self.assertEqual(r.data['source'], 'fallback')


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
