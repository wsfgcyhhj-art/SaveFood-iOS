from django.contrib import admin
from .models import DropoffPoint


@admin.register(DropoffPoint)
class DropoffPointAdmin(admin.ModelAdmin):
    list_display = [
        'id', 'code', 'name', 'type', 'fill_percent', 'is_full',
        'address', 'is_active', 'created_at',
    ]
    list_filter = ['type', 'is_full', 'is_active']
    search_fields = ['code', 'name', 'address', 'contact_phone']
    readonly_fields = ['created_at', 'updated_at']
