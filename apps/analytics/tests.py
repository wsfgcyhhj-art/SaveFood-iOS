import json
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APITestCase

from apps.dropoff_points.models import DropoffPoint
from apps.impact.models import FarmerProfile, NotificationLog, PointsAdjustment
from apps.organizations.models import Organization
from apps.requests.models import FoodRequest
from apps.rewards.models import Reward, UserReward

User = get_user_model()


@override_settings(
    GEMINI_API_KEY='',
    TELEGRAM_BOT_TOKEN='',
    CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}},
)
class AdminConsoleAPITests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email='admin@console.test', full_name='Главный Админ', role='admin',
            is_staff=True, is_superuser=True, is_verified=True, is_email_verified=True,
        )
        self.donor = User.objects.create_user(
            email='donor@console.test', full_name='Айгуль Донор', role='donor',
            phone='+996 555 100 100', points_balance=200, is_email_verified=True,
        )
        self.volunteer = User.objects.create_user(
            email='vol@console.test', full_name='Тимур Волонтёр', role='volunteer',
            phone='+996 555 200 200', is_verified=True, is_email_verified=True,
        )
        self.manager = User.objects.create_user(
            email='mgr@console.test', full_name='Алина Менеджер', role='manager',
            is_verified=True, is_email_verified=True,
        )
        self.business = User.objects.create_user(
            email='b2b@console.test', full_name='Ресторан Ала-Тоо', role='business',
            is_verified=True, is_email_verified=True,
        )
        self.farmer = User.objects.create_user(
            email='farmer@console.test', full_name='Фермер Чуй', role='farmer',
            is_verified=True, is_email_verified=True,
        )
        self.org = Organization.objects.create(
            name='Чистый Бишкек', contact_phone='+996 555 300 300',
            manager=self.manager, is_verified=True,
        )
        self.volunteer.organization = self.org
        self.volunteer.save(update_fields=['organization'])

        self.shelter = DropoffPoint.objects.create(
            name='Приют Чуй', type='EDIBLE', facility_kind='shelter',
            address='Бишкек, Чуй 12', latitude='42.876200', longitude='74.590300',
            daily_limit_kg=Decimal('80.00'),
        )
        self.farm_point = DropoffPoint.objects.create(
            name='Ферма Аламедин', type='RECYCLING', facility_kind='farm',
            address='Аламудун', latitude='42.910150', longitude='74.636700',
            daily_limit_kg=Decimal('150.00'),
        )
        self.farmer_profile = FarmerProfile.objects.create(
            user=self.farmer, point=self.farm_point, daily_limit_kg=Decimal('150.00'), fractions=['compost'],
        )

        self.req_edible = FoodRequest.objects.create(
            donor=self.donor, volunteer=self.volunteer, dropoff_point=self.shelter,
            title='Свежий плов', description='Горячий плов', weight_kg=Decimal('4.00'),
            contact_phone='+996 555 100 100', latitude='42.870600', longitude='74.589800',
            address='Бишкек, Московская 10', ai_category='EDIBLE', final_category='EDIBLE',
            status='DELIVERED', points_reward=120, points_awarded=True,
        )
        self.req_b2b = FoodRequest.objects.create(
            donor=self.business, volunteer=self.volunteer, dropoff_point=self.shelter,
            title='Банкетная партия', description='Выпечка и салаты', weight_kg=Decimal('20.00'),
            contact_phone='+996 555 400 400', latitude='42.876200', longitude='74.590300',
            address='Бишкек, Чуй 55', ai_category='EDIBLE', final_category='EDIBLE',
            status='DELIVERED', points_reward=400, points_awarded=True,
        )
        self.req_recycling = FoodRequest.objects.create(
            donor=self.donor, title='Овощные очистки', description='Для компоста',
            weight_kg=Decimal('6.00'), contact_phone='+996 555 100 100',
            latitude='42.878600', longitude='74.604800', address='Бишкек, Ахунбаева 20',
            ai_category='RECYCLING', final_category='RECYCLING', status='CREATED',
        )
        self.req_not_food = FoodRequest.objects.create(
            donor=self.donor, title='Ошибочная карточка', description='Не еда',
            weight_kg=Decimal('1.00'), contact_phone='+996 555 100 100',
            latitude='42.874600', longitude='74.569800', address='Бишкек',
            ai_category='NOT_FOOD', final_category='NOT_FOOD', status='CREATED',
        )

        self.reward = Reward.objects.create(
            sponsor_name='Sierra Coffee', title='Кофе и круассан',
            description='Бонус партнёра', points_cost=150, stock_quantity=10, is_active=True,
        )
        UserReward.objects.create(user=self.donor, reward=self.reward, points_spent=150)

    def test_admin_console_endpoints_reject_anonymous_and_non_admin_roles(self):
        endpoints = [
            '/api/v1/admin-console/overview/',
            '/api/v1/admin-console/requests/',
            '/api/v1/admin-console/organizations/',
            '/api/v1/admin-console/users/',
            '/api/v1/admin-console/dropoff-points/',
            '/api/v1/admin-console/rewards/',
        ]
        for url in endpoints:
            self.assertEqual(self.client.get(url).status_code, 401, url)

        for non_admin in [self.donor, self.volunteer, self.manager, self.business, self.farmer]:
            self.client.force_authenticate(non_admin)
            for url in endpoints:
                self.assertEqual(self.client.get(url).status_code, 403, f'{non_admin.role} -> {url}')

        self.client.force_authenticate(self.admin)
        for url in endpoints:
            self.assertEqual(self.client.get(url).status_code, 200, url)

    def test_overview_returns_analytics_role_breakdown_distribution_and_logs(self):
        NotificationLog.objects.create(user=self.volunteer, event='TEST_LOG', text='Тест лог бота', status='logged')
        self.client.force_authenticate(self.admin)
        resp = self.client.get('/api/v1/admin-console/overview/')
        self.assertEqual(resp.status_code, 200)
        data = resp.data
        self.assertEqual(data['saved_edible_kg'], 24.0)
        self.assertEqual(data['recycled_kg'], 0.0)
        self.assertEqual(data['co2_prevented_kg'], 60.0)
        self.assertEqual(data['users_total'], 6)
        self.assertEqual(data['users_by_role']['donor'], 1)
        self.assertEqual(data['users_by_role']['volunteer'], 1)
        self.assertEqual(data['users_by_role']['manager'], 1)
        self.assertEqual(data['users_by_role']['b2b'], 1)
        self.assertEqual(data['users_by_role']['business'], 1)
        self.assertEqual(data['users_by_role']['farmer'], 1)
        self.assertEqual(data['requests_active'], 2)
        self.assertEqual(data['requests_completed'], 2)
        self.assertEqual(data['coupons_issued'], 1)
        self.assertEqual(data['food_distribution']['shelters_kg'], 4.0)
        self.assertEqual(data['food_distribution']['recycling_kg'], 6.0)
        self.assertEqual(data['food_distribution']['b2b_kg'], 20.0)
        self.assertGreaterEqual(len(data['top_volunteers']), 1)
        self.assertEqual(data['top_volunteers'][0]['deliveries_count'], 2)
        self.assertGreaterEqual(len(data['recent_notifications']), 1)
        self.assertLessEqual(len(data['recent_notifications']), 15)

    def test_requests_moderation_filter_patch_cancel_and_delete(self):
        self.client.force_authenticate(self.admin)

        r_not_food = self.client.get('/api/v1/admin-console/requests/?category=NOT_FOOD')
        self.assertEqual(r_not_food.status_code, 200)
        self.assertEqual(len(r_not_food.data['results']), 1)
        self.assertEqual(r_not_food.data['results'][0]['id'], self.req_not_food.pk)

        r_search = self.client.get('/api/v1/admin-console/requests/?status=CREATED&search=очистки')
        self.assertEqual(r_search.status_code, 200)
        self.assertEqual([item['id'] for item in r_search.data['results']], [self.req_recycling.pk])

        # Change category and weight -> points recalculated
        patch_resp = self.client.patch(
            f'/api/v1/admin-console/requests/{self.req_recycling.pk}/',
            {'final_category': 'EDIBLE', 'weight_kg': '5.00'},
            format='json',
        )
        self.assertEqual(patch_resp.status_code, 200, patch_resp.data)
        self.assertEqual(patch_resp.data['final_category'], 'EDIBLE')
        self.assertEqual(Decimal(patch_resp.data['weight_kg']), Decimal('5.00'))

        # Cancel request -> status CANCELLED + NotificationLog created
        cancel_resp = self.client.patch(
            f'/api/v1/admin-console/requests/{self.req_recycling.pk}/',
            {'status': 'CANCELLED'},
            format='json',
        )
        self.assertEqual(cancel_resp.status_code, 200)
        self.assertEqual(cancel_resp.data['status'], 'CANCELLED')
        self.assertTrue(NotificationLog.objects.filter(food_request=self.req_recycling, event='CANCELLED').exists())

        # Hard delete erroneous request
        del_resp = self.client.delete(f'/api/v1/admin-console/requests/{self.req_not_food.pk}/')
        self.assertEqual(del_resp.status_code, 204)
        self.assertFalse(FoodRequest.objects.filter(pk=self.req_not_food.pk).exists())

    def test_organizations_crud_verify_and_manager_assignment(self):
        self.client.force_authenticate(self.admin)
        candidate = User.objects.create_user(
            email='newmgr@console.test', full_name='Новый Менеджер', role='donor', is_email_verified=True,
        )
        create_resp = self.client.post(
            '/api/v1/admin-console/organizations/',
            {
                'name': 'Фонд Добрый Бишкек',
                'contact_phone': '+996 555 777 888',
                'description': 'Волонтёрский фонд',
                'manager': candidate.pk,
                'is_verified': False,
            },
            format='json',
        )
        self.assertEqual(create_resp.status_code, 201, create_resp.data)
        org_id = create_resp.data['id']
        candidate.refresh_from_db()
        self.assertEqual(candidate.role, 'manager')
        self.assertEqual(candidate.organization_id, org_id)
        self.assertTrue(candidate.is_verified)

        # Assigning same manager to another org fails cleanly with 400
        dup_resp = self.client.post(
            '/api/v1/admin-console/organizations/',
            {'name': 'Конфликтная Орг', 'manager': candidate.pk},
            format='json',
        )
        self.assertEqual(dup_resp.status_code, 400)

        # Verify organization
        verify_resp = self.client.patch(
            f'/api/v1/admin-console/organizations/{org_id}/',
            {'is_verified': True},
            format='json',
        )
        self.assertEqual(verify_resp.status_code, 200)
        self.assertTrue(verify_resp.data['is_verified'])

    def test_users_management_role_block_self_guard_and_points_adjustment_audit(self):
        self.client.force_authenticate(self.admin)

        # Role alias b2b works
        r_b2b = self.client.get('/api/v1/admin-console/users/?role=b2b')
        self.assertEqual(r_b2b.status_code, 200)
        self.assertEqual(len(r_b2b.data['results']), 1)

        # Self-block and self-demote rejected
        self.assertEqual(
            self.client.patch(f'/api/v1/admin-console/users/{self.admin.pk}/', {'is_active': False}, format='json').status_code,
            400,
        )
        self.assertEqual(
            self.client.patch(f'/api/v1/admin-console/users/{self.admin.pk}/', {'role': 'donor'}, format='json').status_code,
            400,
        )

        # Points adjustment without reason fails
        no_reason = self.client.patch(
            f'/api/v1/admin-console/users/{self.donor.pk}/',
            {'points_delta': 50},
            format='json',
        )
        self.assertEqual(no_reason.status_code, 400)

        # Negative balance rejected
        underflow = self.client.patch(
            f'/api/v1/admin-console/users/{self.donor.pk}/',
            {'points_delta': -500, 'points_reason': 'Списание'},
            format='json',
        )
        self.assertEqual(underflow.status_code, 400)

        # Valid role + verify + block + points adjustment with reason
        ok = self.client.patch(
            f'/api/v1/admin-console/users/{self.donor.pk}/',
            {
                'role': 'volunteer',
                'is_verified': True,
                'is_active': False,
                'points_delta': 75,
                'points_reason': 'Бонус за помощь на питче',
            },
            format='json',
        )
        self.assertEqual(ok.status_code, 200, ok.data)
        self.donor.refresh_from_db()
        self.assertEqual(self.donor.role, 'volunteer')
        self.assertTrue(self.donor.is_verified)
        self.assertFalse(self.donor.is_active)
        self.assertEqual(self.donor.points_balance, 275)
        adj = PointsAdjustment.objects.get(user=self.donor)
        self.assertEqual(adj.delta, 75)
        self.assertEqual(adj.balance_before, 200)
        self.assertEqual(adj.balance_after, 275)
        self.assertEqual(adj.reason, 'Бонус за помощь на питче')
        self.assertEqual(adj.admin, self.admin)

    def test_dropoff_points_crud_with_lat_lng_and_facility_kind(self):
        self.client.force_authenticate(self.admin)
        create_resp = self.client.post(
            '/api/v1/admin-console/dropoff-points/',
            {
                'name': 'Компост-хаб Южный',
                'facility_kind': 'compost',
                'lat': '42.812345',
                'lng': '74.612345',
                'address': 'Бишкек, южная магистраль',
                'daily_limit_kg': '250.00',
            },
            format='json',
        )
        self.assertEqual(create_resp.status_code, 201, create_resp.data)
        self.assertEqual(create_resp.data['type'], 'RECYCLING')
        self.assertEqual(create_resp.data['facility_kind'], 'compost')
        self.assertEqual(create_resp.data['lat'], '42.812345')
        self.assertEqual(Decimal(create_resp.data['daily_limit_kg']), Decimal('250.00'))

        # Updating farmer point daily limit syncs FarmerProfile
        sync_resp = self.client.patch(
            f'/api/v1/admin-console/dropoff-points/{self.farm_point.pk}/',
            {'daily_limit_kg': '220.00'},
            format='json',
        )
        self.assertEqual(sync_resp.status_code, 200)
        self.farmer_profile.refresh_from_db()
        self.assertEqual(self.farmer_profile.daily_limit_kg, Decimal('220.00'))

        # Delete created point
        del_resp = self.client.delete(f"/api/v1/admin-console/dropoff-points/{create_resp.data['id']}/")
        self.assertEqual(del_resp.status_code, 204)

    def test_rewards_crud_immediately_visible_to_donors(self):
        self.client.force_authenticate(self.admin)
        create_resp = self.client.post(
            '/api/v1/admin-console/rewards/',
            {
                'sponsor_name': 'EcoMarket KG',
                'title': 'Скидка 300 сом на эко-продукты',
                'description': 'Действует во всех филиалах Бишкека',
                'points_cost': 220,
                'stock_quantity': 25,
                'is_active': True,
            },
            format='json',
        )
        self.assertEqual(create_resp.status_code, 201, create_resp.data)
        reward_id = create_resp.data['id']

        # Donor sees it immediately in /api/v1/rewards/
        self.client.force_authenticate(self.donor)
        public_list = self.client.get('/api/v1/rewards/').data
        items = public_list['results'] if isinstance(public_list, dict) else public_list
        self.assertTrue(any(r['id'] == reward_id for r in items))

        # Admin updates and deactivates -> disappears from donor catalog
        self.client.force_authenticate(self.admin)
        patch_resp = self.client.patch(
            f'/api/v1/admin-console/rewards/{reward_id}/',
            {'points_cost': 190, 'is_active': False},
            format='json',
        )
        self.assertEqual(patch_resp.status_code, 200)
        self.assertEqual(patch_resp.data['points_cost'], 190)

        self.client.force_authenticate(self.donor)
        public_after = self.client.get('/api/v1/rewards/').data
        items_after = public_after['results'] if isinstance(public_after, dict) else public_after
        self.assertFalse(any(r['id'] == reward_id for r in items_after))

        # Admin deletes reward
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(f'/api/v1/admin-console/rewards/{reward_id}/').status_code, 204)

    def test_admin_can_create_user_via_post_and_overview_returns_up_to_15_logs(self):
        self.client.force_authenticate(self.admin)
        for i in range(18):
            NotificationLog.objects.create(user=self.volunteer, event=f'EVT_{i}', text=f'Log {i}', status='logged')
        ov = self.client.get('/api/v1/admin-console/overview/').data
        self.assertEqual(len(ov['recent_notifications']), 15)

        resp = self.client.post(
            '/api/v1/admin-console/users/',
            {
                'email': 'created.vol@console.test',
                'full_name': 'Созданный Волонтёр',
                'phone': '+996 555 888 999',
                'role': 'volunteer',
                'organization': self.org.pk,
                'password': 'StrongPassword123',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 201, resp.data)
        self.assertEqual(resp.data['role'], 'volunteer')
        self.assertTrue(resp.data['is_verified'])
        self.assertTrue(User.objects.filter(email='created.vol@console.test').exists())

    @override_settings(
        DEMO_ENABLED=True,
        TELEGRAM_BOT_USERNAME='savefoods_bot',
        FRONTEND_URL='https://82.27.77.11.sslip.io',
    )
    def test_public_config_endpoint_returns_runtime_settings_and_dictionaries(self):
        self.client.force_authenticate(user=None)
        resp = self.client.get('/api/v1/config/')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data['telegram_bot_username'], 'savefoods_bot')
        self.assertEqual(resp.data['frontend_url'], 'https://82.27.77.11.sslip.io')
        self.assertTrue(resp.data['demo_enabled'])
        self.assertEqual(len(resp.data['demo_roles']), 6)
        self.assertIn('map_default_center', resp.data)
        self.assertIn('impact_rates', resp.data)
        self.assertIn('statuses', resp.data['dictionaries'])
        self.assertIn('quick_box_presets', resp.data['dictionaries'])

        with override_settings(DEMO_ENABLED=False):
            off = self.client.get('/api/v1/config/')
            self.assertEqual(off.status_code, 200)
            self.assertFalse(off.data['demo_enabled'])
            self.assertEqual(off.data['demo_roles'], [])

    def test_swagger_openapi_schema_and_localhost_cors(self):
        self.client.force_authenticate(user=None)
        swagger_resp = self.client.get('/swagger/')
        self.assertEqual(swagger_resp.status_code, 200)

        schema_resp = self.client.get('/api/schema/', HTTP_ACCEPT='application/json')
        self.assertEqual(schema_resp.status_code, 200)
        schema = json.loads(schema_resp.content.decode('utf-8'))
        schemes = schema.get('components', {}).get('securitySchemes', {})
        self.assertIn('jwtAuth', schemes)
        self.assertEqual(schemes['jwtAuth'].get('scheme'), 'bearer')
        self.assertIn('POSAPIKey', schemes)

        paths = schema.get('paths', {})
        for expected_path in (
            '/api/v1/config/',
            '/api/v1/ai/analyze-food/',
            '/api/v1/requests/',
            '/api/v1/rewards/',
            '/api/v1/achievements/',
            '/api/v1/telegram/link/',
            '/api/v1/business/batches/',
            '/api/v1/farmer/profile/',
            '/api/v1/pos/sync-leftovers/',
            '/api/v1/admin-console/overview/',
        ):
            self.assertIn(expected_path, paths)

        generic_api_ops = [
            f'{method.upper()} {path}'
            for path, methods in paths.items()
            for method, op in methods.items()
            if isinstance(op, dict) and op.get('tags') == ['api']
        ]
        self.assertEqual(generic_api_ops, [])

        cors_resp = self.client.options(
            '/api/v1/requests/',
            HTTP_ORIGIN='http://localhost:5173',
            HTTP_ACCESS_CONTROL_REQUEST_METHOD='POST',
            HTTP_ACCESS_CONTROL_REQUEST_HEADERS='authorization,content-type,x-pos-api-key',
        )
        self.assertEqual(cors_resp.status_code, 200)
        self.assertEqual(cors_resp.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173')
        self.assertIn('x-pos-api-key', cors_resp.headers.get('Access-Control-Allow-Headers', '').lower())
