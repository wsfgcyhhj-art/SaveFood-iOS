from django.contrib import admin
from .models import DropoffPoint


@admin.register(DropoffPoint)
class DropoffPointAdmin(admin.ModelAdmin):
    list_display = ['id', 'name', 'type', 'address', 'latitude', 'longitude', 'is_active', 'created_at']
    list_filter = ['type', 'is_active']
    search_fields = ['name', 'address', 'contact_phone']
    readonly_fields = ['created_at', 'updated_at']
