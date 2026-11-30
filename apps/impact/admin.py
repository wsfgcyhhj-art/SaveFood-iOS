from django.contrib import admin
from .models import Badge, UserBadge, NotificationLog, BusinessProfile, FarmerProfile, FarmerReceipt, POSSync
for model in [Badge, UserBadge, NotificationLog, BusinessProfile, FarmerProfile, FarmerReceipt, POSSync]:
    admin.site.register(model)
