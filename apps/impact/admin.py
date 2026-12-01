from django.contrib import admin
from .models import Badge, UserBadge, NotificationLog, BusinessProfile, FarmerProfile, FarmerReceipt, POSSync, PointsAdjustment
for model in [Badge, UserBadge, NotificationLog, BusinessProfile, FarmerProfile, FarmerReceipt, POSSync, PointsAdjustment]:
    admin.site.register(model)
