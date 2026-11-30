from django.urls import path, include
from rest_framework.routers import SimpleRouter

from .views import DropoffPointViewSet

router = SimpleRouter()
router.register('', DropoffPointViewSet, basename='dropoff-points')

urlpatterns = [
    path('', include(router.urls)),
]
