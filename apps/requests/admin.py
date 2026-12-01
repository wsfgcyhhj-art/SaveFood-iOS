from django.contrib import admin
from .models import FoodRequest, FoodRequestPhoto


class FoodRequestPhotoInline(admin.TabularInline):
    model = FoodRequestPhoto
    extra = 0


@admin.register(FoodRequest)
class FoodRequestAdmin(admin.ModelAdmin):
    list_display = [
        'id', 'donor', 'volunteer', 'contact_phone', 'food_type',
        'ai_category', 'final_category', 'weight_kg',
        'points_reward', 'points_awarded', 'status', 'created_at',
    ]
    list_filter = ['status', 'ai_category', 'final_category', 'points_awarded', 'created_at']
    search_fields = ['title', 'description', 'address', 'contact_phone', 'donor__email', 'volunteer__email']
    readonly_fields = ['created_at', 'updated_at', 'accepted_at', 'picked_up_at', 'delivered_at']
    inlines = [FoodRequestPhotoInline]


@admin.register(FoodRequestPhoto)
class FoodRequestPhotoAdmin(admin.ModelAdmin):
    list_display = ['id', 'food_request', 'created_at']
    readonly_fields = ['created_at']
