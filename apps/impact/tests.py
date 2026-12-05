import tempfile
import io
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch, Mock
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db import transaction
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase
from apps.requests.models import FoodRequest
from apps.rewards.models import Reward
from apps.dropoff_points.models import DropoffPoint
from .models import Badge, UserBadge, BusinessProfile, FarmerProfile, FarmerReceipt, NotificationLog, POSSync
from .services import seed_badges, new_pos_key, notify
from .tasks import send_notification, pickup_reminders

User = get_user_model()


@override_settings(GEMINI_API_KEY='', TELEGRAM_BOT_TOKEN='',
    CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class RoadmapTests(APITestCase):
    def setUp(self):
        seed_badges()
        self.donor = User.objects.create_user(email='donor@test.example', full_name='Donor')
        self.volunteer = User.objects.create_user(email='vol@test.example', full_name='Volunteer', role='volunteer', is_verified=True)
        self.business = User.objects.create_user(email='b2b@test.example', full_name='Cafe', role='business')
        self.business_profile = BusinessProfile.objects.create(user=self.business, name='Cafe')
        self.farmer = User.objects.create_user(email='farm@test.example', full_name='Farm', role='farmer')
        self.point = DropoffPoint.objects.create(name='Farm', type='RECYCLING', address='Bishkek', latitude=42.9, longitude=74.6)
        self.farm = FarmerProfile.objects.create(user=self.farmer, point=self.point, daily_limit_kg=30, fractions=['compost'])

    def food(self, **kwargs):
        values = dict(donor=self.donor, title='Food', description='Food', weight_kg=10,
                      latitude=42.87, longitude=74.59, address='Bishkek')
        values.update(kwargs)
        return FoodRequest.objects.create(**values)

    def login(self, user):
        self.client.force_authenticate(user)

    def test_badges_created_pickup_delivery_and_redemption_are_unique(self):
        food = self.food()
        self.assertTrue(UserBadge.objects.filter(user=self.donor, badge__code='first').exists())
        self.login(self.volunteer)
        self.assertEqual(self.client.patch(f'/api/v1/requests/{food.pk}/accept/').status_code, 200)
        self.assertEqual(self.client.patch(f'/api/v1/requests/{food.pk}/pickup/').status_code, 200)
        self.assertTrue(UserBadge.objects.filter(user=self.donor, badge__code='bishkek').exists())
        self.assertTrue(UserBadge.objects.filter(user=self.volunteer, badge__code='bishkek').exists())
        self.assertEqual(self.client.patch(f'/api/v1/requests/{food.pk}/pickup/').status_code, 400)
        self.assertEqual(self.client.patch(f'/api/v1/requests/{food.pk}/deliver/').status_code, 200)
        for i in range(4):
            self.food(status='DELIVERED', volunteer=self.volunteer)
        self.assertTrue(UserBadge.objects.filter(user=self.volunteer, badge__code='lightning').exists())
        self.assertTrue(UserBadge.objects.filter(user=self.donor, badge__code='hero').exists())
        self.food(status='DELIVERED', final_category='RECYCLING', volunteer=self.volunteer)
        self.assertTrue(UserBadge.objects.filter(user=self.donor, badge__code='zero').exists())
        reward = Reward.objects.create(title='Cup', sponsor_name='Test', points_cost=1)
        self.login(self.donor)
        self.assertEqual(self.client.post(f'/api/v1/rewards/{reward.pk}/redeem/').status_code, 201)
        self.assertTrue(UserBadge.objects.filter(user=self.donor, badge__code='ambassador').exists())
        response = self.client.get('/api/v1/achievements/').json()
        self.assertEqual(len(response['badges']), 6)
        self.assertEqual(UserBadge.objects.filter(user=self.donor, badge__code='first').count(), 1)
        leaders = self.client.get('/api/v1/leaderboard/').json()
        self.assertEqual(len(leaders), 2)
        self.assertNotIn('email', leaders[0])

    def test_business_batch_validation_schedule_and_private_keys(self):
        self.login(self.donor)
        self.assertEqual(self.client.get('/api/v1/business/profile/').status_code, 403)
        self.login(self.business)
        payload = dict(title='Banquet', description='Fresh food', food_kind='hot_meals', weight_kg=20,
                       expiry_info='Today', storage_conditions='Cold', sender_liability_accepted=True)
        r = self.client.post('/api/v1/business/batches/', payload)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['donor'], self.business.pk)
        self.assertEqual(r.data['status'], 'CREATED')
        self.assertIsNotNone(FoodRequest.objects.get(pk=r.data['id']).sender_liability_accepted_at)
        self.assertEqual(self.client.post('/api/v1/business/batches/', dict(payload, weight_kg=101)).status_code, 400)
        self.assertEqual(self.client.post('/api/v1/business/batches/', dict(payload, weight_kg=9)).status_code, 400)
        self.assertEqual(self.client.patch('/api/v1/business/profile/', {'schedule_enabled': True, 'pickup_time': '22:30'}).status_code, 200)
        self.business_profile.refresh_from_db()
        self.assertTrue(self.business_profile.schedule_enabled)
        key = self.client.post('/api/v1/business/pos-key/').data['key']
        self.business_profile.refresh_from_db()
        self.assertNotEqual(self.business_profile.pos_key_hash, key)
        self.assertNotIn(key, str(self.client.get('/api/v1/business/profile/').data))
        self.food(donor=self.business, status='PICKED_UP', weight_kg=20)
        stats = self.client.get('/api/v1/business/analytics/').data
        self.assertEqual(stats['saved_kg'], 20)
        self.assertEqual(stats['co2_kg'], 50)

    def test_pos_auth_validation_classification_replay_and_revocation(self):
        key = new_pos_key(self.business_profile)
        self.client.force_authenticate(user=None)
        data = {'reference': 'shift-1', 'sender_liability_accepted': True, 'items': [dict(name='Свежая выпечка', weight_kg=12, expiry_info='Today', storage_conditions='Cold'),
                                                dict(name='Овощные очистки', weight_kg=10, expiry_info='Today', storage_conditions='Box')]}
        url = '/api/v1/pos/sync-leftovers/'
        self.assertEqual(self.client.post(url, data, format='json').status_code, 401)
        without_consent = {field: value for field, value in data.items() if field != 'sender_liability_accepted'}
        self.assertEqual(self.client.post(url, without_consent, format='json', HTTP_X_POS_API_KEY=key).status_code, 400)
        r = self.client.post(url, data, format='json', HTTP_X_POS_API_KEY=key)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(FoodRequest.objects.filter(pk__in=r.data['request_ids'], final_category='RECYCLING').count(), 1)
        self.assertEqual(self.client.post(url, data, format='json', HTTP_X_POS_API_KEY=key).status_code, 200)
        self.assertEqual(POSSync.objects.count(), 1)
        data['items'][0]['weight_kg'] = 13
        self.assertEqual(self.client.post(url, data, format='json', HTTP_X_POS_API_KEY=key).status_code, 409)
        data['reference'] = 'bad'
        data['items'][1]['weight_kg'] = -1
        count = FoodRequest.objects.count()
        self.assertEqual(self.client.post(url, data, format='json', HTTP_X_POS_API_KEY=key).status_code, 400)
        self.assertEqual(FoodRequest.objects.count(), count)
        self.login(self.business)
        self.client.delete('/api/v1/business/pos-key/')
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.post(url, data, format='json', HTTP_X_POS_API_KEY=key).status_code, 401)

    def test_farmer_acceptance_status_category_ownership_capacity_and_repeat(self):
        food = self.food(status='PICKED_UP', final_category='RECYCLING', volunteer=self.volunteer)
        url = f'/api/v1/farmer/{food.pk}/receive/'
        self.login(self.donor)
        self.assertEqual(self.client.post(url, {'fraction': 'compost'}).status_code, 403)
        self.login(self.volunteer)
        self.assertEqual(self.client.patch(f'/api/v1/requests/{food.pk}/deliver/', {'dropoff_point_id': self.point.pk}).status_code, 400)
        self.login(self.farmer)
        self.assertEqual(self.client.post(url, {'fraction': 'biogas'}).status_code, 400)
        self.farm.daily_limit_kg = 5
        self.farm.save()
        self.assertEqual(self.client.post(url, {'fraction': 'compost'}).status_code, 400)
        self.farm.daily_limit_kg = 30
        self.farm.save()
        self.assertEqual(self.client.post(url, {'fraction': 'compost'}).status_code, 200)
        self.assertEqual(self.client.post(url, {'fraction': 'compost'}).status_code, 400)
        self.assertEqual(FarmerReceipt.objects.count(), 1)
        food.refresh_from_db()
        self.assertEqual(food.dropoff_point, self.point)
        self.assertEqual(self.client.get('/api/v1/farmer/profile/').data['remaining_kg'], 20)
        other = DropoffPoint.objects.create(name='Other', type='RECYCLING', address='Other', latitude=42.9, longitude=74.6)
        food2 = self.food(status='PICKED_UP', final_category='RECYCLING', dropoff_point=other)
        self.assertEqual(self.client.post(f'/api/v1/farmer/{food2.pk}/receive/', {'fraction': 'compost'}).status_code, 403)
        self.assertEqual(self.client.post('/api/v1/farmer/999999/receive/', {'fraction': 'compost'}).status_code, 404)
        edible = self.food(status='PICKED_UP')
        self.assertEqual(self.client.post(f'/api/v1/farmer/{edible.pk}/receive/', {'fraction': 'compost'}).status_code, 400)

    def test_notifications_without_bot_persist_and_do_not_send(self):
        food = self.food()
        log = NotificationLog.objects.get(user=self.volunteer, food_request=food, event='CREATED')
        with patch('apps.impact.tasks.requests.post') as post:
            self.assertEqual(send_notification(log.pk), 'logged')
            post.assert_not_called()
        self.assertEqual(log.status, 'logged')
        self.login(self.volunteer)
        self.assertEqual(self.client.get('/api/v1/telegram/link/').data['notifications'][0]['event'], 'CREATED')

    @override_settings(TELEGRAM_BOT_TOKEN='test-token')
    def test_legacy_new_request_notification_hides_sender_phone(self):
        self.volunteer.telegram_chat_id = '1234'
        self.volunteer.save(update_fields=['telegram_chat_id'])
        log = NotificationLog.objects.create(
            user=self.volunteer, event='CREATED',
            text='Открыть заявку\nТелефон отправителя: +996 555 123 456\nКарта',
        )
        with patch('apps.impact.tasks.requests.post', return_value=Mock(ok=True, json=lambda: {'ok': True})) as post:
            self.assertEqual(send_notification(log.pk), 'sent')
            self.assertEqual(post.call_args.kwargs['json']['text'], 'Открыть заявку\nКарта')
        self.login(self.volunteer)
        notification = self.client.get('/api/v1/telegram/link/').data['notifications'][0]
        self.assertEqual(notification['text'], 'Открыть заявку\nКарта')

    @override_settings(TELEGRAM_WEBHOOK_SECRET='test-secret', TELEGRAM_BOT_USERNAME='SaveFoodTestBot')
    def test_telegram_link_secret_expiration_single_use_and_private_chat(self):
        self.login(self.donor)
        r = self.client.post('/api/v1/telegram/link/')
        self.assertIn('https://t.me/SaveFoodTestBot?start=', r.data['url'])
        self.donor.refresh_from_db()
        code = self.donor.telegram_link_code
        body = {'message': {'text': '/start '+code, 'chat': {'id': 1234, 'type': 'private'}, 'from': {'id': 1234}}}
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.post('/api/v1/telegram/webhook/', body, format='json').status_code, 403)
        self.assertEqual(self.client.post('/api/v1/telegram/webhook/', body, format='json', HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN='test-secret').status_code, 200)
        self.donor.refresh_from_db()
        self.assertEqual(self.donor.telegram_chat_id, '1234')
        self.assertIsNone(self.donor.telegram_link_code)
        self.client.post('/api/v1/telegram/webhook/', body, format='json', HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN='test-secret')
        self.assertEqual(NotificationLog.objects.filter(event='LINKED').count(), 1)
        self.login(self.donor)
        self.client.delete('/api/v1/telegram/link/')
        self.client.post('/api/v1/telegram/link/')
        self.donor.refresh_from_db()
        self.donor.telegram_link_expires_at = timezone.now()-timedelta(minutes=1)
        self.donor.save()
        body['message']['text'] = '/start '+self.donor.telegram_link_code
        self.client.force_authenticate(user=None)
        self.client.post('/api/v1/telegram/webhook/', body, format='json', HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN='test-secret')
        self.donor.refresh_from_db()
        self.assertIsNone(self.donor.telegram_chat_id)

    @override_settings(TELEGRAM_BOT_TOKEN='test-token')
    def test_telegram_transport_failure_is_logged_without_secret(self):
        self.donor.telegram_chat_id = '1234'
        self.donor.save()
        log = NotificationLog.objects.create(user=self.donor, event='TEST', text='hello')
        with patch('apps.impact.tasks.requests.post', return_value=Mock(ok=False, status_code=401)):
            self.assertEqual(send_notification(log.pk), 'failed')
        log.refresh_from_db()
        self.assertEqual(log.error, 'telegram_http_401')
        self.assertNotIn('test-token', log.error)

    def test_schedule_is_daily_idempotent_and_does_not_invent_food(self):
        self.business_profile.schedule_enabled = True
        self.business_profile.pickup_time = '00:00'
        self.business_profile.save()
        pickup_reminders()
        pickup_reminders()
        self.assertEqual(NotificationLog.objects.filter(user=self.business, event='SCHEDULE').count(), 1)
        self.assertEqual(FoodRequest.objects.count(), 0)

    @override_settings(DEMO_ENABLED=True)
    def test_seed_new_roles_keys_badges_and_passwords_survive_reruns(self):
        media = tempfile.TemporaryDirectory()
        self.addCleanup(media.cleanup)
        media_settings = self.settings(MEDIA_ROOT=media.name)
        media_settings.enable()
        self.addCleanup(media_settings.disable)
        call_command('seed_demo', stdout=io.StringIO())
        business = User.objects.get(email='b2b@demo.savefood.test')
        farmer = User.objects.get(email='farmer@demo.savefood.test')
        self.assertTrue(business.check_password('FIdWA9NE8B9QSowAm8fY'))
        self.assertTrue(farmer.check_password('FIdWA9NE8B9QSowAm8fY'))
        profile = BusinessProfile.objects.get(user=business)
        self.assertTrue(profile.pos_key_hash)
        profile.pos_key_hash = ''
        profile.save()
        counts = (FoodRequest.objects.count(), Badge.objects.count(), UserBadge.objects.count())
        call_command('seed_demo', stdout=io.StringIO())
        self.assertEqual(counts, (FoodRequest.objects.count(), Badge.objects.count(), UserBadge.objects.count()))
        profile.refresh_from_db()
        self.assertEqual(profile.pos_key_hash, '')

    @override_settings(TELEGRAM_BOT_TOKEN='test-token')
    def test_notification_dispatch_waits_for_commit_and_rollback_removes_log(self):
        self.donor.telegram_chat_id = '1234'
        self.donor.save()
        with patch('apps.impact.services.enqueue') as enqueue:
            with self.captureOnCommitCallbacks(execute=True):
                try:
                    with transaction.atomic():
                        notify(self.donor, 'ROLLBACK', 'Never sent')
                        raise ValueError('rollback')
                except ValueError:
                    pass
            enqueue.assert_not_called()
            self.assertFalse(NotificationLog.objects.filter(event='ROLLBACK').exists())
            with self.captureOnCommitCallbacks(execute=True):
                log = notify(self.donor, 'COMMIT', 'Sent after commit')
                enqueue.assert_not_called()
            enqueue.assert_called_once_with(log.pk)

    def test_b2b_quick_box_presets_and_winnow_financial_analytics(self):
        self.login(self.business)
        for preset, expected_kg, expected_cat in [
            ('bakery_box', Decimal('4.00'), 'EDIBLE'),
            ('hot_meals_box', Decimal('12.00'), 'EDIBLE'),
            ('farm_prep_box', Decimal('15.00'), 'RECYCLING'),
        ]:
            r = self.client.post('/api/v1/business/quick-box/', {'preset': preset, 'sender_liability_accepted': True}, format='json')
            self.assertEqual(r.status_code, 201, r.data)
            self.assertEqual(Decimal(r.data['weight_kg']), expected_kg)
            self.assertEqual(r.data['final_category'], expected_cat)

        self.food(donor=self.business, status='DELIVERED', weight_kg=10, final_category='EDIBLE', food_type='hot_meals')
        analytics = self.client.get('/api/v1/business/analytics/').data
        self.assertEqual(analytics['food_value_saved_kgs'], 3800)
        self.assertEqual(analytics['waste_disposal_saved_kgs'], 180)
        self.assertEqual(analytics['total_savings_kgs'], 3980)
        self.assertGreaterEqual(len(analytics['category_breakdown']), 1)

    def test_volunteer_patronage_toggle_and_priority_telegram_notifications(self):
        self.login(self.donor)
        self.assertEqual(self.client.get('/api/v1/volunteer/patronage/').status_code, 403)

        self.login(self.volunteer)
        init = self.client.get('/api/v1/volunteer/patronage/')
        self.assertEqual(init.status_code, 200)
        self.assertTrue(any(b['id'] == self.business_profile.pk and not b['subscribed'] for b in init.data['businesses']))

        sub = self.client.post('/api/v1/volunteer/patronage/', {'business_id': self.business_profile.pk}, format='json')
        self.assertEqual(sub.status_code, 200)
        self.assertTrue(any(b['id'] == self.business_profile.pk and b['subscribed'] for b in sub.data['businesses']))

        # New batch from that business triggers a priority notification for the patron volunteer
        self.login(self.business)
        batch = self.client.post('/api/v1/business/quick-box/', {'preset': 'bakery_box', 'sender_liability_accepted': True}, format='json')
        self.assertEqual(batch.status_code, 201)
        log = NotificationLog.objects.get(user=self.volunteer, food_request_id=batch.data['id'], event='CREATED')
        self.assertIn('ПРИОРИТЕТ', log.text)
