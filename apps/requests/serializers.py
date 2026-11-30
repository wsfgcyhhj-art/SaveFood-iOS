from django.db import transaction
from rest_framework import serializers

from apps.users.serializers import UserShortInfoSerializer
from apps.dropoff_points.serializers import DropoffPointSerializer
from .models import FoodRequest, FoodRequestPhoto, SuitabilityCategory
from .ai_service import analyze_food_with_gemini, calculate_points_reward


class FoodRequestPhotoSerializer(serializers.ModelSerializer):
    class Meta:
        model = FoodRequestPhoto
        fields = ['id', 'image', 'created_at']


class FoodAnalyzeInputSerializer(serializers.Serializer):
    photo = serializers.ImageField(required=False, allow_null=True)
    description = serializers.CharField(required=True)
    weight_kg = serializers.DecimalField(max_digits=7, decimal_places=2, required=False, default=1.00)


class FoodAnalyzeOutputSerializer(serializers.Serializer):
    food_type = serializers.CharField()
    ai_category = serializers.ChoiceField(choices=SuitabilityCategory.choices)
    ai_comment = serializers.CharField()
    points_reward = serializers.IntegerField()
    source = serializers.CharField()


class FoodRequestSerializer(serializers.ModelSerializer):
    photos = FoodRequestPhotoSerializer(many=True, read_only=True)
    donor_detail = UserShortInfoSerializer(source='donor', read_only=True)
    volunteer_detail = UserShortInfoSerializer(source='volunteer', read_only=True)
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
            'created_at', 'updated_at',
        ]

    def create(self, validated_data):
        uploaded_photos = validated_data.pop('uploaded_photos', [])
        photo = validated_data.get('photo')
        description = validated_data.get('description', '')
        weight_kg = float(validated_data.get('weight_kg') or 1.0)

        if not validated_data.get('ai_comment') or not validated_data.get('food_type'):
            ai_result = analyze_food_with_gemini(
                description=description,
                image_file=photo,
                weight_kg=weight_kg,
            )
            validated_data.setdefault('food_type', ai_result['food_type'])
            validated_data.setdefault('ai_category', ai_result['ai_category'])
            validated_data.setdefault('ai_comment', ai_result['ai_comment'])
            validated_data.setdefault('points_reward', ai_result['points_reward'])

        if not validated_data.get('final_category'):
            validated_data['final_category'] = validated_data.get('ai_category', SuitabilityCategory.EDIBLE)

        if not validated_data.get('points_reward'):
            validated_data['points_reward'] = calculate_points_reward(
                validated_data['final_category'],
                weight_kg,
            )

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
