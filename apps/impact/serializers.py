from decimal import Decimal
from rest_framework import serializers
from apps.base.fields import AcceptedConsentField, LIABILITY_REQUIRED
from .models import BusinessProfile

KINDS = ['hot_meals', 'bakery', 'salads', 'ingredients', 'recycling']
FRACTIONS = ['cattle_feed', 'poultry_feed', 'compost', 'biogas']


class BusinessSerializer(serializers.ModelSerializer):
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=42, max_value=44)
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=73, max_value=76)
    class Meta:
        model = BusinessProfile
        fields = ['name', 'address', 'latitude', 'longitude', 'pickup_time', 'schedule_enabled', 'pos_key_hint']
        read_only_fields = ['pos_key_hint']


class BatchSerializer(serializers.Serializer):
    sender_liability_accepted = AcceptedConsentField(LIABILITY_REQUIRED)
    title = serializers.CharField(max_length=255)
    description = serializers.CharField(max_length=5000)
    weight_kg = serializers.DecimalField(max_digits=7, decimal_places=2, min_value=10, max_value=100)
    food_kind = serializers.ChoiceField(choices=KINDS)
    expiry_info = serializers.CharField(max_length=255)
    storage_conditions = serializers.CharField(max_length=255)
    pickup_time_window = serializers.CharField(max_length=255, required=False)


class POSItemSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=255)
    weight_kg = serializers.DecimalField(max_digits=7, decimal_places=2, min_value=Decimal('0.01'), max_value=100)
    description = serializers.CharField(max_length=1000, required=False, default='Остатки смены POS')
    food_kind = serializers.ChoiceField(choices=KINDS, required=False)
    expiry_info = serializers.CharField(max_length=255)
    storage_conditions = serializers.CharField(max_length=255)


class POSInputSerializer(serializers.Serializer):
    sender_liability_accepted = AcceptedConsentField(LIABILITY_REQUIRED, required=False)
    reference = serializers.CharField(max_length=100, help_text='Уникальный ID смены/чека; повтор безопасен')
    items = POSItemSerializer(many=True, min_length=1, max_length=100)


class FarmerSerializer(serializers.Serializer):
    daily_limit_kg = serializers.DecimalField(max_digits=9, decimal_places=2, min_value=0, max_value=10000)
    fractions = serializers.ListField(child=serializers.ChoiceField(choices=FRACTIONS), min_length=1, max_length=4)
    is_active = serializers.BooleanField()


class ReceiveSerializer(serializers.Serializer):
    fraction = serializers.ChoiceField(choices=FRACTIONS)


class POSOutputSerializer(serializers.Serializer):
    request_ids = serializers.ListField(child=serializers.IntegerField())
    replayed = serializers.BooleanField()


class QuickBoxSerializer(serializers.Serializer):
    sender_liability_accepted = AcceptedConsentField(LIABILITY_REQUIRED)
    preset = serializers.ChoiceField(choices=['bakery_box', 'hot_meals_box', 'farm_prep_box'])


class PatronageToggleSerializer(serializers.Serializer):
    business_id = serializers.IntegerField(required=False, allow_null=True)
    district = serializers.CharField(max_length=80, required=False, allow_blank=True)
    subscribed = serializers.BooleanField(required=False, allow_null=True)

    def validate(self, attrs):
        biz = attrs.get('business_id')
        dist = (attrs.get('district') or '').strip()
        if bool(biz) == bool(dist):
            raise serializers.ValidationError('Укажите либо business_id, либо district.')
        attrs['district'] = dist
        return attrs
