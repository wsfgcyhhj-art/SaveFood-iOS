from django.contrib import admin
from .models import Reward, UserReward


@admin.register(Reward)
class RewardAdmin(admin.ModelAdmin):
    list_display = ['id', 'sponsor_name', 'title', 'points_cost', 'stock_quantity', 'is_active', 'created_at']
    list_filter = ['is_active', 'sponsor_name']
    search_fields = ['sponsor_name', 'title', 'description']
    readonly_fields = ['created_at', 'updated_at']


@admin.register(UserReward)
class UserRewardAdmin(admin.ModelAdmin):
    list_display = ['id', 'user', 'reward', 'points_spent', 'qr_code_token', 'is_used', 'created_at']
    list_filter = ['is_used', 'created_at']
    search_fields = ['user__email', 'reward__title', 'qr_code_token']
    readonly_fields = ['created_at', 'updated_at']
