from django.contrib import admin
from django.urls import path, include
from django.conf.urls.static import static
from django.conf import settings
from rest_framework.permissions import AllowAny
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularSwaggerView,
    SpectacularRedocView,
)

from apps.users.urls import auth_urlpatterns, users_urlpatterns, admin_users_urlpatterns
from apps.organizations.urls import admin_organizations_urlpatterns, manager_urlpatterns
from apps.requests.urls import urlpatterns as requests_urlpatterns, ai_urlpatterns
from apps.dropoff_points.urls import urlpatterns as dropoff_points_urlpatterns, boxes_urlpatterns
from apps.rewards.urls import urlpatterns as rewards_urlpatterns
from apps.analytics.urls import urlpatterns as stats_urlpatterns
from apps.analytics.admin_console import admin_console_urlpatterns
from apps.analytics.config_view import AppConfigView

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/v1/config/', AppConfigView.as_view(), name='app-config'),
    path('api/v1/', include('apps.impact.urls')),
    path('api/v1/admin-console/', include(admin_console_urlpatterns)),

    path(
        'api/schema/',
        SpectacularAPIView.as_view(permission_classes=[AllowAny], authentication_classes=[]),
        name='schema',
    ),
    path(
        'swagger/',
        SpectacularSwaggerView.as_view(url_name='schema', permission_classes=[AllowAny], authentication_classes=[]),
        name='swagger-ui',
    ),
    path(
        'redoc/',
        SpectacularRedocView.as_view(url_name='schema', permission_classes=[AllowAny], authentication_classes=[]),
        name='redoc',
    ),

    path('api/v1/auth/', include(auth_urlpatterns)),
    path('api/v1/users/', include(users_urlpatterns)),
    path('api/v1/admin/', include(admin_users_urlpatterns)),
    path('api/v1/admin/', include(admin_organizations_urlpatterns)),
    path('api/v1/manager/', include(manager_urlpatterns)),
    path('api/v1/ai/', include(ai_urlpatterns)),
    path('api/v1/requests/', include(requests_urlpatterns)),
    path('api/v1/dropoff-points/', include(dropoff_points_urlpatterns)),
    path('api/v1/boxes/', include(boxes_urlpatterns)),
    path('api/v1/rewards/', include(rewards_urlpatterns)),
    path('api/v1/stats/', include(stats_urlpatterns)),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
