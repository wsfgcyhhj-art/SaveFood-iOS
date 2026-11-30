from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import CustomUser


@admin.register(CustomUser)
class CustomUserAdmin(UserAdmin):
    list_display = [
        'email', 'full_name', 'phone', 'role', 'organization',
        'points_balance', 'is_verified', 'is_active', 'is_email_verified', 'created_at',
    ]
    list_filter = ['role', 'is_verified', 'is_active', 'is_email_verified', 'organization']
    search_fields = ['email', 'full_name', 'phone']
    ordering = ['-created_at']

    fieldsets = (
        (None, {'fields': ('email', 'password')}),
        ('Личные данные', {'fields': ('full_name', 'phone', 'avatar', 'organization', 'points_balance')}),
        ('Роль и доступ', {'fields': ('role', 'is_verified', 'is_active', 'is_email_verified', 'is_staff', 'is_superuser')}),
        ('Даты', {'fields': ('last_login', 'created_at', 'updated_at')}),
    )
    readonly_fields = ['created_at', 'updated_at', 'last_login']

    add_fieldsets = (
        (None, {
            'classes': ('wide',),
            'fields': ('email', 'full_name', 'phone', 'role', 'organization', 'password1', 'password2'),
        }),
    )
