from django.urls import path, include
from rest_framework.routers import SimpleRouter

from .views import DropoffPointViewSet
from .smart_box import (
    SmartBoxCommandView,
    SmartBoxDetailView,
    SmartBoxScanView,
    SmartBoxTelemetryView,
)

router = SimpleRouter()
router.register('', DropoffPointViewSet, basename='dropoff-points')

urlpatterns = [
    path('', include(router.urls)),
]

boxes_urlpatterns = [
    path('<str:box_id>/', SmartBoxDetailView.as_view(), name='smart-box-detail'),
    path('<str:box_id>/scan/', SmartBoxScanView.as_view(), name='smart-box-scan'),
    path('<str:box_id>/command/', SmartBoxCommandView.as_view(), name='smart-box-command'),
    path('<str:box_id>/telemetry/', SmartBoxTelemetryView.as_view(), name='smart-box-telemetry'),
]
