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

    def ttl(self, key: str) -> int:
        if key not in self.store:
            return -2
        val = self.ttls.get(key)
        return -1 if val is None else int(val)


def make_test_image(name='food.jpg') -> SimpleUploadedFile:
    buf = io.BytesIO()
    Image.new('RGB', (64, 64), color=(34, 139, 34)).save(buf, format='JPEG')
    return SimpleUploadedFile(name, buf.getvalue(), content_type='image/jpeg')


@override_settings(
    DEMO_ENABLED=True,
    GEMINI_API_KEY='',
    SMART_BOX_STATION_KEY='',
    CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}},
)
class SmartBoxTests(APITestCase):
    def setUp(self):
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
                'fill_percent': 0,
            },
        )
        not_found = self.client.get('/api/v1/boxes/missing_box/')
        self.assertEqual(not_found.status_code, 404)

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
                {'photo': make_test_image(), 'description': 'Яблоки'},
                format='multipart',
            )

        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['box_id'], 'station_01')
        self.assertTrue(res.data['is_edible'])
        self.assertEqual(res.data['ai_category'], 'edible')
        self.assertEqual(res.data['box_number'], 1)
        self.assertEqual(res.data['command'], '1')
        self.assertEqual(res.data['points_earned'], 150)

        self.assertEqual(self.fake_redis.get('box_cmd:station_01'), '1')
        self.assertEqual(self.fake_redis.ttl('box_cmd:station_01'), 20)

        req = FoodRequest.objects.get(dropoff_point=self.station)
        self.assertEqual(req.status, FoodRequestStatus.CREATED)
        self.assertEqual(req.final_category, 'EDIBLE')
        self.assertFalse(req.points_awarded)
        self.donor.refresh_from_db()
        self.assertEqual(self.donor.points_balance, 100)

    def test_scan_edible_authenticated_awards_points(self):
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
                {'photo': make_test_image()},
                format='multipart',
            )

        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['command'], '1')
        auth_user.refresh_from_db()
        self.assertEqual(auth_user.points_balance, 70)
        req = FoodRequest.objects.get(dropoff_point=self.station, donor=auth_user)
        self.assertTrue(req.points_awarded)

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
                {'photo': make_test_image(), 'description': 'Очистки'},
                format='multipart',
            )

        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(res.data['is_edible'])
        self.assertEqual(res.data['ai_category'], 'recycle')
        self.assertEqual(res.data['box_number'], 2)
        self.assertEqual(res.data['command'], '2')
        self.assertEqual(self.fake_redis.get('box_cmd:station_01'), '2')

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
                {'photo': make_test_image()},
                format='multipart',
            )

        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(res.data['is_edible'])
        self.assertEqual(res.data['ai_category'], 'not_food')
        self.assertIsNone(res.data['box_number'])
        self.assertIsNone(res.data['command'])
        self.assertEqual(res.data['points_earned'], 0)
        self.assertIsNone(self.fake_redis.get('box_cmd:station_01'))
        self.assertEqual(FoodRequest.objects.filter(dropoff_point=self.station).count(), 0)

    def test_scan_unknown_station_returns_404(self):
        res = self.client.post(
            '/api/v1/boxes/unknown_station/scan/',
            {'photo': make_test_image()},
            format='multipart',
        )
        self.assertEqual(res.status_code, 404)

    def test_command_polling_is_atomic_and_respects_station_key(self):
        self.fake_redis.set('box_cmd:station_01', '1', ex=20)

        first = self.client.get('/api/v1/boxes/station_01/command/')
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.data, {'box_id': 'station_01', 'command': '1'})

        second = self.client.get('/api/v1/boxes/station_01/command/')
        self.assertEqual(second.status_code, 200)
        self.assertEqual(second.data, {'box_id': 'station_01', 'command': None})

        with override_settings(SMART_BOX_STATION_KEY='secret-box-key'):
            self.fake_redis.set('box_cmd:station_01', '2', ex=20)
            denied = self.client.get('/api/v1/boxes/station_01/command/')
            self.assertEqual(denied.status_code, 403)
            allowed = self.client.get(
                '/api/v1/boxes/station_01/command/',
                HTTP_X_STATION_KEY='secret-box-key',
            )
            self.assertEqual(allowed.status_code, 200)
            self.assertEqual(allowed.data['command'], '2')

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
        self.assertFalse(self.station.is_full)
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
