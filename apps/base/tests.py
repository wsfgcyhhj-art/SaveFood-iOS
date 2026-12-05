from datetime import timedelta
from importlib import import_module
from types import SimpleNamespace
from unittest.mock import patch

from django.apps import apps
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connection
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.base.fields import LIABILITY_REQUIRED
from apps.requests.models import FoodRequest

User = get_user_model()


@override_settings(GEMINI_API_KEY='')
class SenderLiabilityTests(APITestCase):
    def test_publish_requires_explicit_consent_and_records_server_time(self):
        for role in (User.Role.DONOR, User.Role.BUSINESS):
            with self.subTest(role=role):
                user = User.objects.create_user(f'{role}@example.test', 'Отправитель', role=role)
                self.client.force_authenticate(user)
                payload = {
                    'title': 'Плов',
                    'description': 'Свежий плов',
                    'contact_phone': '+996 555 123 456',
                    'weight_kg': '2',
                    'latitude': '42.87',
                    'longitude': '74.59',
                    'address': 'Бишкек',
                }
                url = '/api/v1/requests/'
                for consent in ({}, {'sender_liability_accepted': False}):
                    response = self.client.post(url, {**payload, **consent}, format='json')
                    self.assertEqual(response.status_code, 400, response.data)
                    self.assertEqual(response.data['detail'], [LIABILITY_REQUIRED])
                    self.assertEqual(response.data['code'], ['sender_liability_required'])
                self.assertFalse(FoodRequest.objects.filter(donor=user).exists())

                response = self.client.post(url, {**payload, 'sender_liability_accepted': True}, format='json')
                self.assertEqual(response.status_code, 201, response.data)
                food = FoodRequest.objects.get(pk=response.data['id'])
                self.assertTrue(food.sender_liability_accepted)
                self.assertIsNotNone(food.sender_liability_accepted_at)
                user.refresh_from_db()
                accepted_at = user.liability_accepted_at
                self.assertIsNotNone(accepted_at)
                self.assertIsNone(user.terms_accepted_at)
                self.assertIsNotNone(self.client.get('/api/v1/users/me/').data['liability_accepted_at'])

                repeated = self.client.post(url, payload, format='json')
                self.assertEqual(repeated.status_code, 201, repeated.data)
                self.assertTrue(repeated.data['sender_liability_accepted'])
                user.refresh_from_db()
                self.assertEqual(user.liability_accepted_at, accepted_at)

                updated = self.client.patch(
                    f'{url}{food.pk}/', {'sender_liability_accepted': False, 'sender_liability_accepted_at': None},
                    format='json',
                )
                self.assertEqual(updated.status_code, 200, updated.data)
                saved_at = food.sender_liability_accepted_at
                food.refresh_from_db()
                self.assertTrue(food.sender_liability_accepted)
                self.assertEqual(food.sender_liability_accepted_at, saved_at)


    def test_backfill_recovers_first_confirmed_request(self):
        user = User.objects.create_user('legacy@example.test', 'Отправитель')
        first = timezone.now() - timedelta(days=5)
        for accepted_at in (first + timedelta(days=2), first):
            FoodRequest.objects.create(
                donor=user, description='Плов', latitude='42.87', longitude='74.59',
                sender_liability_accepted=True, sender_liability_accepted_at=accepted_at,
            )
        migration = import_module('apps.users.migrations.0004_customuser_liability_accepted_at')
        migration.copy_request_consent(apps, SimpleNamespace(connection=connection))
        user.refresh_from_db()
        self.assertEqual(user.liability_accepted_at, first)

    def test_registration_terms_apply_to_request_without_sending_consent(self):
        user = User.objects.create_user('registered@example.test', 'Отправитель', terms_accepted_at=timezone.now())
        self.client.force_authenticate(user)
        response = self.client.post('/api/v1/requests/', {
            'title': 'Плов', 'description': 'Свежий плов', 'contact_phone': '+996 555 123 456',
            'weight_kg': '2', 'latitude': '42.87', 'longitude': '74.59', 'address': 'Бишкек',
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(response.data['sender_liability_accepted'])
        self.assertIsNotNone(response.data['sender_liability_accepted_at'])


@override_settings(GOOGLE_CLIENT_ID='test-client.apps.googleusercontent.com', REQUIRE_EMAIL_VERIFICATION=False)
class RegistrationConsentTests(APITestCase):
    google_url = '/api/v1/auth/google/'
    claims = {
        'sub': '123456789',
        'email': 'donor@gmail.com',
        'email_verified': True,
        'name': 'Айбек Алиев',
        'iss': 'https://accounts.google.com',
    }

    def setUp(self):
        cache.clear()

    def test_password_registration_requires_consent(self):
        payload = {'email': 'new@example.test', 'full_name': 'Тест', 'password': 'Strong-password1'}
        url = '/api/v1/auth/register/'
        for consent in ({}, {'terms_accepted': False}):
            response = self.client.post(url, {**payload, **consent}, format='json')
            self.assertEqual(response.status_code, 400, response.data)
            self.assertIn('terms_accepted', response.data)
        response = self.client.post(url, {**payload, 'terms_accepted': True}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertIsNotNone(User.objects.get(email=payload['email']).terms_accepted_at)

    def test_google_config_is_public_and_reports_feature_availability(self):
        url = '/api/v1/auth/config/'
        self.assertEqual(self.client.get(url).json(), {
            'google_client_id': 'test-client.apps.googleusercontent.com',
            'google_auth_enabled': True,
        })
        with self.settings(GOOGLE_CLIENT_ID=''):
            self.assertEqual(self.client.get(url).json(), {'google_client_id': '', 'google_auth_enabled': False})
            self.assertEqual(self.client.post(self.google_url, {'credential': 'signed'}, format='json').status_code, 400)

    @patch('apps.users.google_auth.id_token.verify_oauth2_token')
    def test_google_registration_accepts_consent_and_links_stable_subject(self, verify):
        verify.return_value = self.claims
        payload = {'credential': 'signed', 'role': 'volunteer'}
        response = self.client.post(self.google_url, payload, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(response.data['code'], 'terms_required')
        self.assertFalse(User.objects.filter(email=self.claims['email']).exists())

        response = self.client.post(self.google_url, {**payload, 'terms_accepted': True}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data['is_new_user'])
        user = User.objects.get(email=self.claims['email'])
        self.assertEqual(user.full_name, self.claims['name'])
        self.assertEqual(user.role, User.Role.VOLUNTEER)
        self.assertTrue(user.is_email_verified)
        self.assertIsNotNone(user.terms_accepted_at)
        self.assertFalse(user.has_usable_password())
        self.assertEqual(response.data['user']['id'], user.pk)
        verify.assert_called()
        self.assertEqual(verify.call_args.args[2], 'test-client.apps.googleusercontent.com')

        verify.return_value = {**self.claims, 'email': 'changed@gmail.com'}
        returned = self.client.post(self.google_url, {'credential': 'second-token'}, format='json')
        self.assertEqual(returned.status_code, 200, returned.data)
        self.assertFalse(returned.data['is_new_user'])
        self.assertEqual(returned.data['user']['id'], user.pk)
        self.assertEqual(returned.data['user']['terms_accepted_at'], response.data['user']['terms_accepted_at'])

    @patch('apps.users.google_auth.id_token.verify_oauth2_token')
    def test_google_login_reuses_existing_verified_account_and_issues_jwt(self, verify):
        verify.return_value = self.claims
        user = User.objects.create_user(
            self.claims['email'].upper(), 'Существующее имя', 'Strong-password1',
            role=User.Role.BUSINESS, is_email_verified=True,
        )
        response = self.client.post(self.google_url, {'credential': 'signed', 'role': 'donor'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(response.data['is_new_user'])
        self.assertEqual(response.data['user']['id'], user.pk)
        self.assertEqual(response.data['user']['role'], User.Role.BUSINESS)
        self.assertIn('refresh', response.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.data['access']}")
        self.assertEqual(self.client.get('/api/v1/users/me/').data['id'], user.pk)
        user.refresh_from_db()
        self.assertEqual(user.google_subject, self.claims['sub'])
        self.assertIsNone(user.terms_accepted_at)
        self.assertTrue(user.check_password('Strong-password1'))

    @patch('apps.users.google_auth.id_token.verify_oauth2_token')
    def test_google_rejects_invalid_claims_and_unsafe_account_linking(self, verify):
        payload = {'credential': 'signed', 'terms_accepted': True}
        verify.side_effect = ValueError('invalid signature')
        self.assertEqual(self.client.post(self.google_url, payload, format='json').status_code, 400)
        verify.side_effect = None
        for invalid in ({'email_verified': False}, {'iss': 'https://example.test'}, {'sub': ''}):
            verify.return_value = {**self.claims, **invalid}
            self.assertEqual(self.client.post(self.google_url, payload, format='json').status_code, 400)

        external = User.objects.create_user('person@example.test', 'Существующий аккаунт')
        verify.return_value = {**self.claims, 'email': external.email}
        self.assertEqual(self.client.post(self.google_url, payload, format='json').status_code, 400)
        external.refresh_from_db()
        self.assertIsNone(external.google_subject)

        User.objects.create_user(self.claims['email'], 'Блокировка', is_active=False)
        verify.return_value = self.claims
        self.assertEqual(self.client.post(self.google_url, payload, format='json').status_code, 400)
