from unittest.mock import patch
from django.contrib.auth import get_user_model
from django.test import override_settings
from django.core.cache import cache
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken
from apps.requests.models import FoodRequest

User=get_user_model()
@override_settings(CACHES={'default':{'BACKEND':'django.core.cache.backends.locmem.LocMemCache'}})
class AuditSecurityTests(APITestCase):
 def setUp(self): cache.clear()
 def test_public_request_user_details_are_private(self):
  u=User.objects.create_user(email='private@example.test',phone='private',full_name='Test')
  f=FoodRequest.objects.create(donor=u,description='food',latitude=42.8,longitude=74.5,address='demo')
  r=self.client.get(f'/api/v1/requests/{f.pk}/')
  for field in ['email','phone','points_balance']: self.assertNotIn(field,r.data['donor_detail'])
  self.client.force_authenticate(u)
  self.assertEqual(self.client.get(f'/api/v1/requests/{f.pk}/').data['donor_detail']['email'],u.email)
 def test_google_callback_without_state_does_not_contact_provider(self):
  with patch('apps.users.views.requests.post') as post:
   self.assertEqual(self.client.get('/api/v1/auth/google/redirect/?code=fake').status_code,302);post.assert_not_called()
 def test_google_network_failure_is_not_500(self):
  import requests
  session=self.client.session;session['google_oauth_state']='ok';session.save()
  with patch('apps.users.views.requests.post',side_effect=requests.Timeout):
   self.assertEqual(self.client.get('/api/v1/auth/google/redirect/?code=fake&state=ok').status_code,302)
 def test_password_change_invalidates_access_jwt(self):
  u=User.objects.create_user(email='jwt@example.test',full_name='JWT',password='BeforePassword123')
  token=str(RefreshToken.for_user(u).access_token);u.set_password('AfterPassword123');u.save()
  self.client.credentials(HTTP_AUTHORIZATION='Bearer '+token)
  self.assertEqual(self.client.get('/api/v1/users/me/').status_code,401)

 def test_otp_is_exhausted_after_five_wrong_attempts(self):
  u=User.objects.create_user(email='otp@example.test',full_name='OTP')
  cache.set('otp:'+u.email,'123456',900)
  for _ in range(5):self.assertEqual(self.client.post('/api/v1/auth/verify-email/',{'email':u.email,'code':'999999'}).status_code,400)
  self.assertEqual(self.client.post('/api/v1/auth/verify-email/',{'email':u.email,'code':'123456'}).status_code,400)
  u.refresh_from_db();self.assertFalse(u.is_email_verified)

 def test_password_reset_does_not_enumerate_accounts(self):
  User.objects.create_user(email='exists@example.test',full_name='Exists')
  with patch('apps.users.views.send_otp_email_task.delay') as send:
   a=self.client.post('/api/v1/auth/forgot-password/',{'email':'exists@example.test'})
   b=self.client.post('/api/v1/auth/forgot-password/',{'email':'missing@example.test'})
   self.assertEqual(a.status_code,200);self.assertEqual(a.data,b.data);self.assertEqual(send.call_count,1)
 def test_auth_requests_are_rate_limited(self):
  statuses=[self.client.get('/api/v1/auth/demo/').status_code for _ in range(61)]
  self.assertEqual(statuses[-1],429)

 def test_verified_volunteer_cannot_accept_own_food_for_points(self):
  u=User.objects.create_user(email='self@example.test',full_name='Self',role='volunteer',is_verified=True)
  f=FoodRequest.objects.create(donor=u,description='food',latitude=42.8,longitude=74.5,address='demo')
  self.client.force_authenticate(u);self.assertEqual(self.client.patch(f'/api/v1/requests/{f.pk}/accept/').status_code,403)
  u.refresh_from_db();self.assertEqual(u.points_balance,0)

 def test_admin_login_without_next_redirects_to_admin(self):
  User.objects.create_superuser(email='staff@example.test',full_name='Staff',password='StaffPass123!')
  r=self.client.post('/admin/login/',{'username':'staff@example.test','password':'StaffPass123!'})
  self.assertEqual(r.status_code,302);self.assertEqual(r['Location'],'/admin/')

 def test_dropoff_points_expose_is_farmer_point_flag(self):
  from apps.dropoff_points.models import DropoffPoint
  from apps.impact.models import FarmerProfile
  regular=DropoffPoint.objects.create(name='Regular',type='RECYCLING',address='Bishkek',latitude='42.87',longitude='74.58')
  farm_pt=DropoffPoint.objects.create(name='Farm',type='RECYCLING',address='Bishkek',latitude='42.91',longitude='74.63')
  farmer=User.objects.create_user(email='farm@example.test',full_name='Farm',role='farmer',is_verified=True)
  FarmerProfile.objects.create(user=farmer,point=farm_pt,fractions=['compost'])
  items=self.client.get('/api/v1/dropoff-points/').data
  by_id={p['id']:p for p in (items['results'] if isinstance(items,dict) else items)}
  self.assertFalse(by_id[regular.pk]['is_farmer_point'])
  self.assertTrue(by_id[farm_pt.pk]['is_farmer_point'])
