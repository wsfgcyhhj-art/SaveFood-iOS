import io
import tempfile
from unittest.mock import patch

from PIL import Image
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APITestCase

from apps.requests.models import FoodRequest, FoodRequestStatus
from .models import DropoffPoint, DropoffPointType, FacilityKind

User = get_user_model()


class FakeRedis:
    def __init__(self):
        self.store: dict[str, str] = {}
        self.lists: dict[str, list[str]] = {}
        self.ttls: dict[str, int | None] = {}

    def set(self, key: str, value: str, ex: int | None = None):
        self.store[key] = value
        self.ttls[key] = ex
        return True

    def get(self, key: str):
        return self.store.get(key)

    def getdel(self, key: str):
        val = self.store.pop(key, None)
        self.ttls.pop(key, None)
        return val

    def rpush(self, key: str, *values: str):
        items = self.lists.setdefault(key, [])
        items.extend(values)
        return len(items)

    def lpop(self, key: str):
        items = self.lists.get(key)
        if not items:
            return None
        val = items.pop(0)
        if not items:
            self.lists.pop(key, None)
            self.ttls.pop(key, None)
        return val

    def lrange(self, key: str, start: int, end: int):
        items = self.lists.get(key, [])
        if end == -1:
            return list(items[start:])
        return list(items[start:end + 1])

    def expire(self, key: str, seconds: int):
        if key in self.store or key in self.lists:
            self.ttls[key] = int(seconds)
            return True
        return False

    def ttl(self, key: str) -> int:
        if key not in self.store and key not in self.lists:
            return -2
        val = self.ttls.get(key)
        return -1 if val is None else int(val)


def make_test_image(name='food.jpg') -> SimpleUploadedFile:
    buf = io.BytesIO()
    Image.new('RGB', (64, 64), color=(34, 139, 34)).save(buf, format='JPEG')
    return SimpleUploadedFile(name, buf.getvalue(), content_type='image/jpeg')


@override_settings(
    DEMO_ENABLED=True,
    QA_MODE=True,
    SMART_BOX_FULL_THRESHOLD_PERCENT=85,
    GEMINI_API_KEY='',
    SMART_BOX_STATION_KEY='test-station-key',
    CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}},
)
class SmartBoxTests(APITestCase):
    def setUp(self):
        self.client.credentials(HTTP_X_STATION_KEY='test-station-key')
        media = tempfile.TemporaryDirectory()
        self.addCleanup(media.cleanup)
        media_settings = self.settings(MEDIA_ROOT=media.name)
        media_settings.enable()
        self.addCleanup(media_settings.disable)

        self.fake_redis = FakeRedis()
        self.redis_patcher = patch(
            'apps.dropoff_points.smart_box.get_box_redis',
            return_value=self.fake_redis,
        )
        self.redis_patcher.start()
        self.addCleanup(self.redis_patcher.stop)

        self.donor = User.objects.create_user(
            email='donor@demo.savefood.test',
            full_name='Демо Отправитель',
            role='donor',
            points_balance=100,
        )
        self.station = DropoffPoint.objects.create(
            code='station_01',
            name='Умный эко-бокс SaveFood №1 — Бишкек',
            type=DropoffPointType.SMART_BOX,
            facility_kind=FacilityKind.SMART_BOX,
            address='Бишкек, проспект Чуй, 155',
            latitude='42.874600',
            longitude='74.569800',
            working_hours='24/7',
            is_active=True,
        )

    def test_station_detail_returns_metadata_or_404(self):
        res = self.client.get('/api/v1/boxes/station_01/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(
            res.data,
            {
                'box_id': 'station_01',
                'name': 'Умный эко-бокс SaveFood №1 — Бишкек',
                'address': 'Бишкек, проспект Чуй, 155',
                'is_active': True,
                'is_full': False,
                'is_online': True,
                'fill_percent': 0,
                'pending_pickups_count': 0,
            },
        )
        not_found = self.client.get('/api/v1/boxes/missing_box/')
        self.assertEqual(not_found.status_code, 404)

    @patch('apps.dropoff_points.smart_box.analyze_food_with_gemini')
    def test_scan_requires_sender_liability_before_opening_box(self, analyze):
        for consent in ({}, {'sender_liability_accepted': False}):
            response = self.client.post(
                '/api/v1/boxes/station_01/scan/',
                {'photo': make_test_image(), **consent},
                format='multipart',
            )
            self.assertEqual(response.status_code, 400, response.data)
            self.assertEqual(response.data['code'], ['sender_liability_required'])
        analyze.assert_not_called()
        self.assertFalse(FoodRequest.objects.filter(dropoff_point=self.station).exists())
        self.assertEqual(self.fake_redis.lrange('box_cmd_queue:station_01', 0, -1), [])

    @patch('apps.dropoff_points.smart_box.analyze_food_with_gemini')
    def test_authenticated_first_scan_persists_consent_even_on_rejected_photo(self, analyze):
        self.client.force_authenticate(self.donor)
        analyze.return_value = {'is_food': False, 'ai_category': 'NOT_FOOD'}
        url = '/api/v1/boxes/station_01/scan/'
        initial = self.client.post(url, {
            'photo': make_test_image(), 'sender_liability_accepted': True,
        }, format='multipart')
        self.assertEqual(initial.status_code, 200, initial.data)
        self.assertEqual(initial.data['ai_category'], 'not_food')
        self.donor.refresh_from_db()
        accepted_at = self.donor.liability_accepted_at
        self.assertIsNotNone(accepted_at)

        analyze.return_value = {'is_food': True, 'ai_category': 'EDIBLE', 'source': 'gemini'}
        repeat = self.client.post(url, {'photo': make_test_image()}, format='multipart')
        self.assertEqual(repeat.status_code, 200, repeat.data)
        self.assertTrue(FoodRequest.objects.get(donor=self.donor).sender_liability_accepted)
        self.assertEqual(self.fake_redis.lrange('box_cmd_queue:station_01', 0, -1), ['1'])
        self.donor.refresh_from_db()
        self.assertEqual(self.donor.liability_accepted_at, accepted_at)

    def test_scan_edible_guest_sets_redis_ttl_and_creates_request(self):
        with patch(
            'apps.dropoff_points.smart_box.analyze_food_with_gemini',
            return_value={
                'is_food': True,
                'ai_category': 'EDIBLE',
                'food_type': 'Свежие яблоки',
                'ai_comment': 'Свежие яблоки, пригодны для людей.',
                'storage_requirement': 'ROOM_TEMP',
                'safe_window_hours': 12,
                'estimated_portions': 3,
                'points_reward': 150,
            },
        ):
            res = self.client.post(
                '/api/v1/boxes/station_01/scan/',
                {'sender_liability_accepted': True, 'photo': make_test_image(), 'description': 'Яблоки'},
                format='multipart',
            )

        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['box_id'], 'station_01')
        self.assertTrue(res.data['is_edible'])
        self.assertEqual(res.data['ai_category'], 'edible')
        self.assertEqual(res.data['box_number'], 1)
        self.assertEqual(res.data['command'], '1')
        self.assertEqual(res.data['points_earned'], 150)

        self.assertEqual(self.fake_redis.lrange('box_cmd_queue:station_01', 0, -1), ['1'])
        self.assertEqual(self.fake_redis.ttl('box_cmd_queue:station_01'), 30)

        req = FoodRequest.objects.get(dropoff_point=self.station)
        self.assertIsNone(req.donor_id)
        self.assertTrue(req.sender_liability_accepted)
        self.assertIsNotNone(req.sender_liability_accepted_at)
        self.assertEqual(req.status, FoodRequestStatus.CREATED)
        self.assertEqual(req.final_category, 'EDIBLE')
        self.assertFalse(req.points_awarded)
        self.donor.refresh_from_db()
        self.assertEqual(self.donor.points_balance, 100)

    @override_settings(GEMINI_API_KEY='')
    def test_scan_closes_when_photo_cannot_be_verified(self):
        response = self.client.post(
            '/api/v1/boxes/station_01/scan/', {'sender_liability_accepted': True, 'photo': make_test_image()}, format='multipart',
        )
        self.assertEqual(response.status_code, 503, response.data)
        self.assertEqual(self.fake_redis.lrange('box_cmd_queue:station_01', 0, -1), [])

    @override_settings(GEMINI_API_KEY='')
    def test_scan_rejects_plastic_bag_and_water_bottle(self):
        for description in ('Полиэтиленовый пакет', 'Пластиковая бутылка с водой'):
            with self.subTest(description=description):
                result = self.client.post(
                    '/api/v1/boxes/station_01/scan/',
                    {'sender_liability_accepted': True, 'photo': make_test_image(), 'description': description},
                    format='multipart',
                )
                self.assertEqual(result.status_code, 200, result.data)
                self.assertEqual(result.data['ai_category'], 'not_food')
                self.assertIsNone(result.data['command'])
        self.assertEqual(self.fake_redis.lrange('box_cmd_queue:station_01', 0, -1), [])
        self.assertFalse(FoodRequest.objects.filter(dropoff_point=self.station).exists())

    def test_scan_edible_authenticated_defers_points_until_pickup(self):
        auth_user = User.objects.create_user(
            email='auth_donor@example.test',
            full_name='Авторизованный донор',
            role='donor',
            points_balance=10,
        )
        self.client.force_authenticate(auth_user)
        with patch(
            'apps.dropoff_points.smart_box.analyze_food_with_gemini',
            return_value={
                'is_food': True,
                'ai_category': 'EDIBLE',
                'food_type': 'Выпечка',
                'ai_comment': 'Свежая выпечка.',
                'storage_requirement': 'ROOM_TEMP',
                'safe_window_hours': 24,
                'estimated_portions': 2,
                'points_reward': 60,
            },
        ):
            res = self.client.post(
                '/api/v1/boxes/station_01/scan/',
                {'sender_liability_accepted': True, 'photo': make_test_image()},
                format='multipart',
            )

        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['command'], '1')
        auth_user.refresh_from_db()
        self.assertEqual(auth_user.points_balance, 10)
        req = FoodRequest.objects.get(dropoff_point=self.station, donor=auth_user)
        self.assertFalse(req.points_awarded)
        self.assertEqual(req.points_reward, 60)

    def test_scan_recycling_sets_command_2(self):
        with patch(
            'apps.dropoff_points.smart_box.analyze_food_with_gemini',
            return_value={
                'is_food': True,
                'ai_category': 'RECYCLING',
                'food_type': 'Овощные очистки',
                'ai_comment': 'Подходит для переработки на ферму.',
                'storage_requirement': 'ROOM_TEMP',
                'safe_window_hours': 12,
                'estimated_portions': 0,
                'points_reward': 37,
            },
        ):
            res = self.client.post(
                '/api/v1/boxes/station_01/scan/',
                {'sender_liability_accepted': True, 'photo': make_test_image(), 'description': 'Очистки'},
                format='multipart',
            )

        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(res.data['is_edible'])
        self.assertEqual(res.data['ai_category'], 'recycle')
        self.assertEqual(res.data['box_number'], 2)
        self.assertEqual(res.data['command'], '2')
        self.assertEqual(self.fake_redis.lrange('box_cmd_queue:station_01', 0, -1), ['2'])

    def test_scan_not_food_does_not_write_redis_or_create_request(self):
        with patch(
            'apps.dropoff_points.smart_box.analyze_food_with_gemini',
            return_value={
                'is_food': False,
                'ai_category': 'NOT_FOOD',
                'food_type': 'Не является едой',
                'ai_comment': 'На снимке не обнаружена еда.',
                'storage_requirement': 'ROOM_TEMP',
                'safe_window_hours': 0,
                'estimated_portions': 0,
                'points_reward': 0,
            },
        ):
            res = self.client.post(
                '/api/v1/boxes/station_01/scan/',
                {'sender_liability_accepted': True, 'photo': make_test_image()},
                format='multipart',
            )

        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(res.data['is_edible'])
        self.assertEqual(res.data['ai_category'], 'not_food')
        self.assertIsNone(res.data['box_number'])
        self.assertIsNone(res.data['command'])
        self.assertEqual(res.data['points_earned'], 0)
        self.assertEqual(self.fake_redis.lrange('box_cmd_queue:station_01', 0, -1), [])
        self.assertEqual(FoodRequest.objects.filter(dropoff_point=self.station).count(), 0)

    def test_scan_unknown_station_returns_404(self):
        res = self.client.post(
            '/api/v1/boxes/unknown_station/scan/',
            {'sender_liability_accepted': True, 'photo': make_test_image()},
            format='multipart',
        )
        self.assertEqual(res.status_code, 404)

    def test_command_polling_is_atomic_and_respects_station_key(self):
        self.fake_redis.rpush('box_cmd_queue:station_01', '1')
        self.fake_redis.expire('box_cmd_queue:station_01', 30)

        first = self.client.get('/api/v1/boxes/station_01/command/')
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.data, {'box_id': 'station_01', 'command': '1', 'request_id': None})

        second = self.client.get('/api/v1/boxes/station_01/command/')
        self.assertEqual(second.status_code, 200)
        self.assertEqual(second.data, {'box_id': 'station_01', 'command': None, 'request_id': None})

        self.client.credentials()
        with override_settings(SMART_BOX_STATION_KEY='secret-box-key'):
            self.fake_redis.rpush('box_cmd_queue:station_01', '2')
            denied = self.client.get('/api/v1/boxes/station_01/command/')
            self.assertEqual(denied.status_code, 403)
            allowed = self.client.get(
                '/api/v1/boxes/station_01/command/',
                HTTP_X_STATION_KEY='secret-box-key',
            )
            self.assertEqual(allowed.status_code, 200)
            self.assertEqual(allowed.data['command'], '2')

        self.client.credentials(HTTP_X_STATION_KEY='test-station-key')
        # Обратная совместимость со старым ключом box_cmd:{box_id}.
        self.fake_redis.set('box_cmd:station_01', '1', ex=20)
        legacy = self.client.get('/api/v1/boxes/station_01/command/')
        self.assertEqual(legacy.status_code, 200)
        self.assertEqual(legacy.data['command'], '1')

    def test_full_station_alerts_once_and_rejects_scans_until_volunteer_reset(self):
        volunteer = User.objects.create_user(
            email='box_volunteer@example.test', full_name='Волонтёр', role='volunteer',
            is_verified=True, telegram_chat_id='123456',
        )
        telemetry = '/api/v1/boxes/station_01/telemetry/'
        with patch('apps.dropoff_points.smart_box.notify') as notify:
            for fill, full in [(84, False), (85, True), (90, True), (40, True)]:
                result = self.client.post(telemetry, {'event': 'heartbeat', 'fill_percent': fill}, format='json')
                self.assertEqual(result.status_code, 200, result.data)
                self.assertEqual(result.data['is_full'], full)
            notify.assert_called_once()
            self.assertEqual(notify.call_args.args[:2], (volunteer, 'SMART_BOX_FULL'))

        with patch('apps.dropoff_points.smart_box.analyze_food_with_gemini') as analyze:
            result = self.client.post(
                '/api/v1/boxes/station_01/scan/', {'sender_liability_accepted': True, 'photo': make_test_image()}, format='multipart',
            )
            self.assertEqual(result.status_code, 409, result.data)
            analyze.assert_not_called()

        self.client.force_authenticate(volunteer)
        result = self.client.post(
            '/api/v1/boxes/station_01/control/', {'action': 'close_and_reset'}, format='json',
        )
        self.assertEqual(result.status_code, 200, result.data)
        self.assertFalse(result.data['station_is_full'])

    def test_scan_rechecks_capacity_after_analysis(self):
        def analyze(**kwargs):
            telemetry = self.client.post(
                '/api/v1/boxes/station_01/telemetry/',
                {'event': 'heartbeat', 'fill_percent': 85},
                format='json',
            )
            self.assertTrue(telemetry.data['is_full'])
            return {'is_food': True, 'ai_category': 'EDIBLE'}

        with patch('apps.dropoff_points.smart_box.analyze_food_with_gemini', side_effect=analyze):
            result = self.client.post(
                '/api/v1/boxes/station_01/scan/', {'sender_liability_accepted': True, 'photo': make_test_image()}, format='multipart',
            )
        self.assertEqual(result.status_code, 409, result.data)
        self.assertFalse(FoodRequest.objects.filter(dropoff_point=self.station).exists())
        self.assertEqual(self.fake_redis.lrange('box_cmd_queue:station_01', 0, -1), [])

    def test_telemetry_updates_request_status_and_fill_flag(self):
        food_req = FoodRequest.objects.create(
            donor=self.donor,
            dropoff_point=self.station,
            description='Тест бокса',
            latitude=self.station.latitude,
            longitude=self.station.longitude,
            address=self.station.address,
            status=FoodRequestStatus.CREATED,
        )

        res = self.client.post(
            '/api/v1/boxes/station_01/telemetry/',
            {'event': 'deposited', 'box_number': 1, 'fill_percent': 85},
            format='json',
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['is_full'])
        self.assertEqual(res.data['fill_percent'], 85)
        self.assertEqual(res.data['request_id'], food_req.pk)
        self.assertEqual(res.data['request_status'], FoodRequestStatus.READY_FOR_PICKUP)

        food_req.refresh_from_db()
        self.station.refresh_from_db()
        self.assertEqual(food_req.status, FoodRequestStatus.READY_FOR_PICKUP)
        self.assertTrue(self.station.is_full)
        self.assertEqual(self.station.fill_percent, 85)

        res_clear = self.client.post(
            '/api/v1/boxes/station_01/telemetry/',
            {'event': 'heartbeat', 'fill_percent': 30},
            format='json',
        )
        self.assertEqual(res_clear.status_code, 200)
        self.station.refresh_from_db()
        self.assertTrue(self.station.is_full)
        self.assertEqual(self.station.fill_percent, 30)

    def test_seed_demo_creates_station_01_idempotently(self):
        call_command('seed_demo')
        call_command('seed_demo')
        stations = DropoffPoint.objects.filter(code='station_01')
        self.assertEqual(stations.count(), 1)
        st = stations.first()
        self.assertEqual(st.type, DropoffPointType.SMART_BOX)
        self.assertEqual(st.name, 'Умный эко-бокс SaveFood №1 — Бишкек')
        self.assertFalse(st.is_full)
        self.assertEqual(st.fill_percent, 0)

    def test_volunteer_receives_points_idempotently_on_deliver(self):
        volunteer = User.objects.create_user(
            email='vol_box@example.test',
            full_name='Волонтёр Бокса',
            role='volunteer',
            is_verified=True,
            points_balance=0,
        )
        req = FoodRequest.objects.create(
            donor=self.donor,
            dropoff_point=self.station,
            description='Еда из бокса',
            latitude=self.station.latitude,
            longitude=self.station.longitude,
            address=self.station.address,
            points_reward=75,
            status=FoodRequestStatus.READY_FOR_PICKUP,
        )
        self.client.force_authenticate(volunteer)
        self.assertEqual(self.client.patch(f'/api/v1/requests/{req.pk}/accept/').status_code, 200)
        self.assertEqual(self.client.patch(f'/api/v1/requests/{req.pk}/pickup/').status_code, 200)
        self.assertEqual(self.client.patch(f'/api/v1/requests/{req.pk}/deliver/', {}).status_code, 200)
        volunteer.refresh_from_db()
        self.assertEqual(volunteer.points_balance, 60)
        # Повторный вызов deliver не должен повторно начислять баллы.
        self.assertEqual(self.client.patch(f'/api/v1/requests/{req.pk}/deliver/', {}).status_code, 400)
        volunteer.refresh_from_db()
        self.assertEqual(volunteer.points_balance, 60)

    def test_control_permissions_for_guest_donor_unverified_and_staff(self):
        guest_res = self.client.post(
            '/api/v1/boxes/station_01/control/',
            {'action': 'open_both'},
            format='json',
        )
        self.assertEqual(guest_res.status_code, 401)

        self.client.force_authenticate(self.donor)
        donor_res = self.client.post(
            '/api/v1/boxes/station_01/control/',
            {'action': 'open_both'},
            format='json',
        )
        self.assertEqual(donor_res.status_code, 403)

        unverified_vol = User.objects.create_user(
            email='unverified_vol@example.test',
            full_name='Неподтверждённый волонтёр',
            role='volunteer',
            is_verified=False,
        )
        self.client.force_authenticate(unverified_vol)
        unverified_res = self.client.post(
            '/api/v1/boxes/station_01/control/',
            {'action': 'open_both'},
            format='json',
        )
        self.assertEqual(unverified_res.status_code, 403)

        for role, email in [
            ('volunteer', 'verified_vol@example.test'),
            ('manager', 'mgr_box@example.test'),
            ('admin', 'adm_box@example.test'),
        ]:
            user = User.objects.create_user(
                email=email,
                full_name=f'User {role}',
                role=role,
                is_verified=(role == 'volunteer'),
            )
            self.client.force_authenticate(user)
            ok_res = self.client.post(
                '/api/v1/boxes/station_01/control/',
                {'action': 'open_both'},
                format='json',
            )
            self.assertEqual(ok_res.status_code, 200, ok_res.data)
            self.assertEqual(ok_res.data['command'], 'O')

    def test_control_open_both_and_fifo_queue_order(self):
        volunteer = User.objects.create_user(
            email='vol_fifo@example.test',
            full_name='Волонтёр FIFO',
            role='volunteer',
            is_verified=True,
        )
        self.client.force_authenticate(volunteer)

        res_both = self.client.post(
            '/api/v1/boxes/station_01/control/',
            {'action': 'open_both'},
            format='json',
        )
        self.assertEqual(res_both.status_code, 200)
        self.assertEqual(res_both.data['command'], 'O')

        self.assertEqual(self.client.get('/api/v1/boxes/station_01/command/').data['command'], 'O')
        self.assertIsNone(self.client.get('/api/v1/boxes/station_01/command/').data['command'])

        r1 = self.client.post('/api/v1/boxes/station_01/control/', {'action': 'open_1'}, format='json')
        r2 = self.client.post('/api/v1/boxes/station_01/control/', {'action': 'open_2'}, format='json')
        r3 = self.client.post('/api/v1/boxes/station_01/control/', {'action': 'close_1'}, format='json')
        r4 = self.client.post('/api/v1/boxes/station_01/control/', {'action': 'close_2'}, format='json')
        r5 = self.client.post('/api/v1/boxes/station_01/control/', {'action': 'close_both'}, format='json')

        self.assertEqual([r1.data['command'], r2.data['command'], r3.data['command'], r4.data['command'], r5.data['command']], ['A', 'B', 'a', 'b', 'C'])
        self.assertEqual(self.fake_redis.ttl('box_cmd_queue:station_01'), 30)

        polled = [self.client.get('/api/v1/boxes/station_01/command/').data['command'] for _ in range(6)]
        self.assertEqual(polled, ['A', 'B', 'a', 'b', 'C', None])

    def test_control_close_and_reset_resets_station_and_awards_points_idempotently(self):
        self.station.is_full = True
        self.station.fill_percent = 90
        self.station.save(update_fields=['is_full', 'fill_percent'])

        req_ready = FoodRequest.objects.create(
            donor=self.donor,
            dropoff_point=self.station,
            description='Готовая к забору',
            latitude=self.station.latitude,
            longitude=self.station.longitude,
            address=self.station.address,
            points_reward=60,
            points_awarded=False,
            status=FoodRequestStatus.READY_FOR_PICKUP,
        )
        req_created = FoodRequest.objects.create(
            donor=self.donor,
            dropoff_point=self.station,
            description='Продукт ещё не положили',
            latitude=self.station.latitude,
            longitude=self.station.longitude,
            address=self.station.address,
            points_reward=40,
            points_awarded=False,
            status=FoodRequestStatus.CREATED,
        )
        req_delivered = FoodRequest.objects.create(
            donor=self.donor,
            dropoff_point=self.station,
            description='Уже доставлена',
            latitude=self.station.latitude,
            longitude=self.station.longitude,
            address=self.station.address,
            points_reward=50,
            points_awarded=True,
            status=FoodRequestStatus.DELIVERED,
        )

        volunteer = User.objects.create_user(
            email='vol_reset@example.test',
            full_name='Волонтёр Сброса',
            role='volunteer',
            is_verified=True,
        )
        self.client.force_authenticate(volunteer)

        detail_before = self.client.get('/api/v1/boxes/station_01/')
        self.assertEqual(detail_before.data['pending_pickups_count'], 1)

        res = self.client.post(
            '/api/v1/boxes/station_01/control/',
            {'action': 'close_and_reset'},
            format='json',
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(
            res.data,
            {
                'box_id': 'station_01',
                'action': 'close_and_reset',
                'command': 'C',
                'picked_up_count': 1,
                'station_is_full': False,
                'fill_percent': 0,
            },
        )
        self.assertEqual(self.client.get('/api/v1/boxes/station_01/command/').data['command'], 'C')

        self.station.refresh_from_db()
        self.assertFalse(self.station.is_full)
        self.assertEqual(self.station.fill_percent, 0)

        req_ready.refresh_from_db()
        req_created.refresh_from_db()
        req_delivered.refresh_from_db()
        self.donor.refresh_from_db()

        self.assertEqual(req_ready.status, FoodRequestStatus.PICKED_UP)
        self.assertEqual(req_ready.volunteer_id, volunteer.id)
        self.assertIsNotNone(req_ready.picked_up_at)
        self.assertTrue(req_ready.points_awarded)

        self.assertEqual(req_created.status, FoodRequestStatus.CREATED)
        self.assertIsNone(req_created.volunteer_id)
        self.assertIsNone(req_created.picked_up_at)
        self.assertFalse(req_created.points_awarded)

        self.assertEqual(req_delivered.status, FoodRequestStatus.DELIVERED)
        self.assertEqual(self.donor.points_balance, 160)

        # Повторный сброс идемпотентен.
        res_again = self.client.post(
            '/api/v1/boxes/station_01/control/',
            {'action': 'close_and_reset'},
            format='json',
        )
        self.assertEqual(res_again.status_code, 200)
        self.assertEqual(res_again.data['picked_up_count'], 0)
        self.donor.refresh_from_db()
        self.assertEqual(self.donor.points_balance, 160)

    def test_scan_late_response_over_16s_skips_redis_and_returns_504(self):
        before_count = FoodRequest.objects.count()
        with patch(
            'apps.dropoff_points.smart_box.time.monotonic',
            side_effect=[100.0, 116.2],
        ), patch(
            'apps.dropoff_points.smart_box.analyze_food_with_gemini',
            return_value={
                'is_food': True,
                'ai_category': 'EDIBLE',
                'food_type': 'Плов',
                'ai_comment': 'Свежий плов.',
                'storage_requirement': 'FRIDGE',
                'safe_window_hours': 3,
                'estimated_portions': 2,
                'points_reward': 60,
            },
        ):
            res = self.client.post(
                '/api/v1/boxes/station_01/scan/',
                {'sender_liability_accepted': True, 'photo': make_test_image(), 'description': 'Плов'},
                format='multipart',
            )

        self.assertEqual(res.status_code, 504)
        self.assertEqual(self.fake_redis.lrange('box_cmd_queue:station_01', 0, -1), [])
        self.assertEqual(FoodRequest.objects.count(), before_count)
