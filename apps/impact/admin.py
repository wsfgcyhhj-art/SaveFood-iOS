from django.contrib import admin
from .models import (
    Badge, UserBadge, NotificationLog, BusinessProfile,
    FarmerProfile, FarmerReceipt, POSSync, PointsAdjustment, VolunteerPatronage,
)
for model in [
    Badge, UserBadge, NotificationLog, BusinessProfile,
    FarmerProfile, FarmerReceipt, POSSync, PointsAdjustment, VolunteerPatronage,
]:
    admin.site.register(model)
