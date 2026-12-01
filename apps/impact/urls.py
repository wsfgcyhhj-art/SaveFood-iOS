from django.urls import path, include
from rest_framework.routers import SimpleRouter
from .views import (AchievementView, LeaderboardView, TelegramLinkView, TelegramWebhookView,
                    BusinessViewSet, FarmerViewSet, POSSyncView, VolunteerPatronageView)
router = SimpleRouter()
router.register('business', BusinessViewSet, basename='business')
router.register('farmer', FarmerViewSet, basename='farmer')
urlpatterns = [
    path('achievements/', AchievementView.as_view()),
    path('leaderboard/', LeaderboardView.as_view()),
    path('telegram/link/', TelegramLinkView.as_view()),
    path('telegram/webhook/', TelegramWebhookView.as_view()),
    path('pos/sync-leftovers/', POSSyncView.as_view()),
    path('volunteer/patronage/', VolunteerPatronageView.as_view()),
    path('', include(router.urls)),
]
