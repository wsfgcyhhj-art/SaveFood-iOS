from django.urls import path, include
from rest_framework.routers import SimpleRouter

from .views import FoodRequestViewSet, FoodAnalyzeAPIView

router = SimpleRouter()
router.register('', FoodRequestViewSet, basename='requests')

urlpatterns = [
    path('', include(router.urls)),
]

ai_urlpatterns = [
    path('analyze-food/', FoodAnalyzeAPIView.as_view(), name='ai-analyze-food'),
]
