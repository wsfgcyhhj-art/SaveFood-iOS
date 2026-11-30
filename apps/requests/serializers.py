from django.db import transaction
from decimal import Decimal
from rest_framework import serializers

from apps.users.serializers import UserShortInfoSerializer
from apps.dropoff_points.serializers import DropoffPointSerializer
from .models import FoodRequest, FoodRequestPhoto, SuitabilityCategory
from .ai_service import analyze_food_with_gemini, calculate_points_reward


class RequestUserInfoSerializer(UserShortInfoSerializer):
    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if not user or not user.is_authenticated or (user.pk != instance.pk and user.role != 'admin' and not user.is_superuser):
            for field in ['email', 'phone', 'points_balance']:
                data.pop(field, None)
        return data


class FoodRequestPhotoSerializer(serializers.ModelSerializer):
    class Meta:
        model = FoodRequestPhoto
        fields = ['id', 'image', 'created_at']


class FoodAnalyzeInputSerializer(serializers.Serializer):
    photo = serializers.ImageField(required=False, allow_null=True)
    description = serializers.CharField(required=True)
    weight_kg = serializers.DecimalField(max_digits=7, decimal_places=2, required=False, default=1.00, min_value=Decimal('0.01'))


class FoodAnalyzeOutputSerializer(serializers.Serializer):
    food_type = serializers.CharField()
    ai_category = serializers.ChoiceField(choices=SuitabilityCategory.choices)
    ai_comment = serializers.CharField()
    points_reward = serializers.IntegerField()
    source = serializers.CharField()


class FoodRequestSerializer(serializers.ModelSerializer):
    weight_kg = serializers.DecimalField(max_digits=7, decimal_places=2, min_value=Decimal('0.01'))
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-90, max_value=90)
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-180, max_value=180)
    photos = FoodRequestPhotoSerializer(many=True, read_only=True)
    donor_detail = RequestUserInfoSerializer(source='donor', read_only=True)
    volunteer_detail = RequestUserInfoSerializer(source='volunteer', read_only=True)
    dropoff_point_detail = DropoffPointSerializer(source='dropoff_point', read_only=True)
    lat = serializers.DecimalField(source='latitude', max_digits=9, decimal_places=6, read_only=True)
    lng = serializers.DecimalField(source='longitude', max_digits=9, decimal_places=6, read_only=True)
    uploaded_photos = serializers.ListField(
        child=serializers.ImageField(),
        write_only=True,
        required=False,
    )

    class Meta:
        model = FoodRequest
        fields = [
            'id', 'donor', 'donor_detail', 'volunteer', 'volunteer_detail',
            'dropoff_point', 'dropoff_point_detail',
            'photo', 'photos', 'uploaded_photos',
            'title', 'description', 'weight_kg', 'portions',
            'expiry_info', 'storage_conditions', 'pickup_time_window',
            'food_type', 'ai_category', 'final_category', 'ai_comment',
            'points_reward', 'points_awarded',
            'latitude', 'longitude', 'lat', 'lng', 'address',
            'status', 'accepted_at', 'picked_up_at', 'delivered_at',
            'created_at', 'updated_at',
        ]
        read_only_fields = [
            'id', 'donor', 'donor_detail', 'volunteer', 'volunteer_detail',
            'dropoff_point_detail', 'points_awarded', 'lat', 'lng',
            'status', 'accepted_at', 'picked_up_at', 'delivered_at',
            'points_reward', 'food_type', 'ai_category', 'ai_comment', 'final_category', 'dropoff_point',
            'created_at', 'updated_at',
        ]

    def validate(self, attrs):
        if not self.instance or any(k in attrs for k in ('description', 'photo', 'title', 'expiry_info', 'storage_conditions')):
            values = {k: attrs.get(k, getattr(self.instance, k, '')) for k in (
                'description', 'photo', 'title', 'expiry_info', 'storage_conditions', 'weight_kg',
            )}
            result = analyze_food_with_gemini(
                description='\n'.join(str(values[k]) for k in ('title', 'description', 'expiry_info', 'storage_conditions')),
                image_file=values['photo'] or None,
                weight_kg=float(values['weight_kg']),
            )
            attrs.update({k: result[k] for k in ('food_type', 'ai_category', 'ai_comment')})
            attrs['final_category'] = result['ai_category']
        category = attrs.get('final_category', getattr(self.instance, 'final_category', SuitabilityCategory.EDIBLE))
        weight = attrs.get('weight_kg', getattr(self.instance, 'weight_kg', 1))
        attrs['points_reward'] = calculate_points_reward(category, float(weight))
        return attrs

    def create(self, validated_data):
        uploaded_photos = validated_data.pop('uploaded_photos', [])

        with transaction.atomic():
            food_request = FoodRequest.objects.create(**validated_data)
            if uploaded_photos:
                FoodRequestPhoto.objects.bulk_create([
                    FoodRequestPhoto(food_request=food_request, image=img)
                    for img in uploaded_photos
                ])
            return food_request


class FoodRequestPickupSerializer(serializers.Serializer):
    final_category = serializers.ChoiceField(
        choices=SuitabilityCategory.choices,
        required=False,
        help_text='При необходимости волонтёр может скорректировать категорию при заборе',
    )


class FoodRequestDeliverSerializer(serializers.Serializer):
    dropoff_point_id = serializers.IntegerField(
        required=False,
        allow_null=True,
        help_text='ID точки приёма, куда была доставлена еда',
    )
