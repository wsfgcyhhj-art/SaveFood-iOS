from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed
from drf_spectacular.extensions import OpenApiAuthenticationExtension
from .models import BusinessProfile
from .services import key_hash


class POSKeyAuthentication(BaseAuthentication):
    def authenticate(self, request):
        key = request.headers.get('X-POS-API-Key', '')
        if not key.startswith('sf_pos_') or len(key) > 100:
            raise AuthenticationFailed('Нужен активный X-POS-API-Key.')
        profile = BusinessProfile.objects.select_related('user').filter(pos_key_hash=key_hash(key)).first()
        if not profile or not profile.user.is_active or profile.user.role != 'business':
            raise AuthenticationFailed('POS API Key отозван или недействителен.')
        return profile.user, None

    def authenticate_header(self, request):
        return 'X-POS-API-Key'


class POSKeySchema(OpenApiAuthenticationExtension):
    target_class = 'apps.impact.authentication.POSKeyAuthentication'
    name = 'POSAPIKey'
    def get_security_definition(self, auto_schema):
        return {'type': 'apiKey', 'in': 'header', 'name': 'X-POS-API-Key'}


from drf_spectacular.contrib.rest_framework_simplejwt import SimpleJWTScheme


class ActiveJWTSchema(SimpleJWTScheme):
    target_class = 'apps.users.authentication.ActiveJWTAuthentication'
