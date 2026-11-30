from django.urls import path, include
from rest_framework.routers import SimpleRouter

from .views import AdminOrganizationViewSet, ManagerVolunteerViewSet

admin_org_router = SimpleRouter()
admin_org_router.register('organizations', AdminOrganizationViewSet, basename='admin-organizations')

manager_router = SimpleRouter()
manager_router.register('volunteers', ManagerVolunteerViewSet, basename='manager-volunteers')

admin_organizations_urlpatterns = [
    path('', include(admin_org_router.urls)),
]

manager_urlpatterns = [
    path('', include(manager_router.urls)),
]
