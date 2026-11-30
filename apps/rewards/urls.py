from django.urls import path, include
from rest_framework.routers import SimpleRouter

from .views import RewardViewSet

router = SimpleRouter()
router.register('', RewardViewSet, basename='rewards')

urlpatterns = [
    path('', include(router.urls)),
]
