from rest_framework import serializers
from .models import Reward, UserReward


class RewardSerializer(serializers.ModelSerializer):
    class Meta:
        model = Reward
        fields = [
            'id', 'sponsor_name', 'title', 'description',
            'points_cost', 'image', 'image_url',
            'stock_quantity', 'is_active', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']


class UserRewardSerializer(serializers.ModelSerializer):
    reward_detail = RewardSerializer(source='reward', read_only=True)
    user_points_balance = serializers.IntegerField(source='user.points_balance', read_only=True)

    class Meta:
        model = UserReward
        fields = [
            'id', 'user', 'reward', 'reward_detail',
            'points_spent', 'qr_code_token', 'is_used',
            'user_points_balance', 'created_at',
        ]
        read_only_fields = fields
