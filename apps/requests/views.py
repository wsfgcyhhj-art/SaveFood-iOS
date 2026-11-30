from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone
from rest_framework import viewsets, status, serializers
from rest_framework.decorators import action
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.exceptions import PermissionDenied
from drf_spectacular.utils import extend_schema

from apps.users.permissions import IsVolunteer
from apps.dropoff_points.models import DropoffPoint
from .models import FoodRequest, FoodRequestStatus
from .serializers import (
    FoodRequestSerializer,
    FoodRequestPickupSerializer,
    FoodRequestDeliverSerializer,
    FoodAnalyzeInputSerializer,
    FoodAnalyzeOutputSerializer,
)
from .filters import FoodRequestFilter
from .ai_service import analyze_food_with_gemini, calculate_points_reward


class FoodAnalyzeAPIView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    @extend_schema(
        request=FoodAnalyzeInputSerializer,
        responses={200: FoodAnalyzeOutputSerializer},
    )
    def post(self, request):
        serializer = FoodAnalyzeInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        result = analyze_food_with_gemini(
            description=serializer.validated_data['description'],
            image_file=serializer.validated_data.get('photo'),
            weight_kg=float(serializer.validated_data.get('weight_kg') or 1.0),
        )
        return Response(result, status=status.HTTP_200_OK)


class FoodRequestViewSet(viewsets.ModelViewSet):
    queryset = (
        FoodRequest.objects
        .select_related('donor', 'volunteer', 'dropoff_point')
        .prefetch_related('photos')
        .all()
    )
    serializer_class = FoodRequestSerializer
    filterset_class = FoodRequestFilter
    search_fields = ['title', 'description', 'address', 'food_type']
    ordering_fields = ['created_at', 'status', 'weight_kg', 'points_reward']
    ordering = ['-created_at']
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get_permissions(self):
        if self.action in ['list', 'retrieve', 'map']:
            return [AllowAny()]
        if self.action in ['accept', 'pickup', 'deliver']:
            return [IsVolunteer()]
        return [IsAuthenticated()]

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action in ['update', 'partial_update', 'destroy']:
            qs = qs.select_for_update(of=('self',))
        return qs

    def get_object(self):
        obj = super().get_object()
        if self.action in ['update', 'partial_update', 'destroy']:
            if obj.donor_id != self.request.user.pk:
                raise PermissionDenied('Изменять заявку может только её автор.')
            if obj.status != FoodRequestStatus.CREATED:
                raise serializers.ValidationError('Изменять или отменять можно только созданную заявку.')
        return obj

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        return super().update(request, *args, **kwargs)

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        return super().destroy(request, *args, **kwargs)

    def perform_create(self, serializer):
        serializer.save(donor=self.request.user)

    @extend_schema(responses={200: FoodRequestSerializer(many=True)})
    @action(detail=False, methods=['get'], url_path='my')
    def my(self, request):
        user = request.user
        qs = self.filter_queryset(
            self.get_queryset().filter(Q(donor=user) | Q(volunteer=user))
        )
        page = self.paginate_queryset(qs)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)
        serializer = self.get_serializer(qs, many=True)
        return Response(serializer.data)

    @extend_schema(responses={200: FoodRequestSerializer(many=True)})
    @action(detail=False, methods=['get'], url_path='map')
    def map(self, request):
        qs = self.filter_queryset(self.get_queryset())
        serializer = self.get_serializer(qs, many=True)
        return Response(serializer.data)

    @extend_schema(request=None, responses={200: FoodRequestSerializer})
    @action(detail=True, methods=['patch'], url_path='accept')
    def accept(self, request, pk=None):
        with transaction.atomic():
            food_request = FoodRequest.objects.select_for_update().get(pk=self.get_object().pk)
            if food_request.donor_id == request.user.pk:
                raise PermissionDenied('Нельзя принимать собственную заявку.')
            if food_request.status != FoodRequestStatus.CREATED:
                raise serializers.ValidationError({
                    'detail': f'Заявку можно принять только в статусе CREATED (текущий статус: {food_request.status}).'
                })
            food_request.volunteer = request.user
            food_request.status = FoodRequestStatus.ACCEPTED
            food_request.accepted_at = timezone.now()
            food_request.save(update_fields=['volunteer', 'status', 'accepted_at', 'updated_at'])

        food_request.refresh_from_db()
        return Response(self.get_serializer(food_request).data)

    @extend_schema(request=FoodRequestPickupSerializer, responses={200: FoodRequestSerializer})
    @action(detail=True, methods=['patch'], url_path='pickup')
    def pickup(self, request, pk=None):
        input_serializer = FoodRequestPickupSerializer(data=request.data)
        input_serializer.is_valid(raise_exception=True)

        with transaction.atomic():
            food_request = FoodRequest.objects.select_for_update().select_related('donor').get(pk=self.get_object().pk)
            if food_request.status != FoodRequestStatus.ACCEPTED:
                raise serializers.ValidationError({
                    'detail': f'Подтвердить забор можно только для заявки в статусе ACCEPTED (текущий статус: {food_request.status}).'
                })
            if (
                food_request.volunteer_id != request.user.id
            ):
                raise PermissionDenied({
                    'detail': 'Подтвердить забор может только назначенный на заявку волонтёр.'
                })

            new_category = input_serializer.validated_data.get('final_category')
            if new_category:
                food_request.final_category = new_category
            food_request.points_reward = calculate_points_reward(
                food_request.final_category, float(food_request.weight_kg),
            )

            food_request.status = FoodRequestStatus.PICKED_UP
            food_request.picked_up_at = timezone.now()

            if not food_request.points_awarded:
                donor = food_request.donor
                donor.points_balance = F('points_balance') + food_request.points_reward
                donor.save(update_fields=['points_balance'])
                food_request.points_awarded = True

            food_request.save(update_fields=[
                'final_category', 'points_reward', 'status',
                'picked_up_at', 'points_awarded', 'updated_at',
            ])

        food_request.refresh_from_db()
        return Response(self.get_serializer(food_request).data)

    @extend_schema(request=FoodRequestDeliverSerializer, responses={200: FoodRequestSerializer})
    @action(detail=True, methods=['patch'], url_path='deliver')
    def deliver(self, request, pk=None):
        input_serializer = FoodRequestDeliverSerializer(data=request.data)
        input_serializer.is_valid(raise_exception=True)

        with transaction.atomic():
            food_request = FoodRequest.objects.select_for_update().get(pk=self.get_object().pk)
            if food_request.status != FoodRequestStatus.PICKED_UP:
                raise serializers.ValidationError({
                    'detail': f'Завершить доставку можно только после забора еды в статусе PICKED_UP (текущий статус: {food_request.status}).'
                })
            if (
                food_request.volunteer_id != request.user.id
            ):
                raise PermissionDenied({
                    'detail': 'Завершить доставку может только назначенный на заявку волонтёр.'
                })

            dropoff_point_id = input_serializer.validated_data.get('dropoff_point_id')
            if dropoff_point_id:
                point = DropoffPoint.objects.filter(
                    pk=dropoff_point_id, is_active=True, type=food_request.final_category,
                ).first()
                if not point:
                    raise serializers.ValidationError({'dropoff_point_id': 'Нужна активная точка для этой категории еды.'})
                if hasattr(point, 'farmer_profile'):
                    raise serializers.ValidationError('Приёмку на ферме подтверждает владелец в кабинете фермера.')
                food_request.dropoff_point = point

            food_request.status = FoodRequestStatus.DELIVERED
            food_request.delivered_at = timezone.now()
            food_request.save(update_fields=['dropoff_point', 'status', 'delivered_at', 'updated_at'])

        food_request.refresh_from_db()
        return Response(self.get_serializer(food_request).data)
