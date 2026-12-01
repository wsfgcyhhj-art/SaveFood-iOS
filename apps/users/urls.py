from django.urls import path, include
from drf_spectacular.utils import extend_schema
from rest_framework_simplejwt.views import TokenRefreshView
from rest_framework.routers import SimpleRouter

from .views import (
    AuthViewSet,
    UserProfileViewSet,
    AdminUserViewSet,
    GoogleLoginView,
    GoogleRedirectView,
    SendOTPView,
)

auth_router = SimpleRouter()
auth_router.register('', AuthViewSet, basename='auth')

users_router = SimpleRouter()
users_router.register('', UserProfileViewSet, basename='users')

admin_router = SimpleRouter()
admin_router.register('users', AdminUserViewSet, basename='admin-users')

@extend_schema(tags=['Auth'])
class TaggedTokenRefreshView(TokenRefreshView):
    pass


auth_urlpatterns = [
    path('token/refresh/', TaggedTokenRefreshView.as_view(), name='auth-token-refresh'),
    path('google/', GoogleRedirectView.as_view(), name='auth-google-start'),
    path('google/redirect/', GoogleLoginView.as_view(), name='auth-google-callback'),
    path('send-code/', SendOTPView.as_view(), name='auth-send-code'),
    path('', include(auth_router.urls)),
]

users_urlpatterns = [
    path('', include(users_router.urls)),
]

admin_users_urlpatterns = [
    path('', include(admin_router.urls)),
]
