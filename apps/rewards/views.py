from django.contrib.auth import get_user_model
from django.db import transaction
from rest_framework import viewsets, status, serializers
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema

from apps.users.permissions import IsAdmin
from .models import Reward, UserReward
from .serializers import RewardSerializer, UserRewardSerializer

User = get_user_model()


@extend_schema(tags=['Rewards & Coupons'])
class RewardViewSet(viewsets.ModelViewSet):
    queryset = Reward.objects.all()
    serializer_class = RewardSerializer
    search_fields = ['sponsor_name', 'title', 'description']
    ordering_fields = ['points_cost', 'created_at']

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action in ['list', 'retrieve'] and not (
            self.request.user.is_authenticated and (self.request.user.role == 'admin' or self.request.user.is_superuser)
        ):
            return qs.filter(is_active=True)
        return qs

    def get_permissions(self):
        if self.action in ['list', 'retrieve']:
            return [AllowAny()]
        if self.action in ['redeem', 'my']:
            return [IsAuthenticated()]
        return [IsAdmin()]

    @extend_schema(request=None, responses={201: UserRewardSerializer})
    @action(detail=True, methods=['post'], url_path='redeem')
    def redeem(self, request, pk=None):
        with transaction.atomic():
            reward = Reward.objects.select_for_update().get(pk=self.get_object().pk)
            if not reward.is_active:
                raise serializers.ValidationError({'detail': 'Данная награда больше не активна.'})

            if reward.stock_quantity is not None and reward.stock_quantity <= 0:
                raise serializers.ValidationError({'detail': 'Купоны по данному предложению закончились.'})

            user = User.objects.select_for_update().get(pk=request.user.pk)
            if user.points_balance < reward.points_cost:
                raise serializers.ValidationError({
                    'detail': f'Недостаточно баллов. Требуется: {reward.points_cost}, доступно: {user.points_balance}.'
                })

            user.points_balance -= reward.points_cost
            user.save(update_fields=['points_balance'])

            if reward.stock_quantity is not None:
                reward.stock_quantity -= 1
                reward.save(update_fields=['stock_quantity'])

            user_reward = UserReward.objects.create(
                user=user,
                reward=reward,
                points_spent=reward.points_cost,
            )

        return Response(UserRewardSerializer(user_reward).data, status=status.HTTP_201_CREATED)

    @extend_schema(responses={200: UserRewardSerializer(many=True)})
    @action(detail=False, methods=['get'], url_path='my')
    def my(self, request):
        redemptions = (
            UserReward.objects
            .filter(user=request.user)
            .select_related('reward', 'user')
            .order_by('-created_at')
        )
        return Response(UserRewardSerializer(redemptions, many=True).data)
