from django.contrib.auth import get_user_model
from django.db.models import Sum, Count
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema, inline_serializer

from apps.requests.models import FoodRequest, FoodRequestStatus, SuitabilityCategory
from apps.organizations.models import Organization
from apps.dropoff_points.models import DropoffPoint
from .serializers import StatsSummarySerializer

User = get_user_model()


@extend_schema(tags=['Analytics & Stats'])
class StatsViewSet(viewsets.GenericViewSet):
    queryset = FoodRequest.objects.none()
    permission_classes = [AllowAny]
    serializer_class = StatsSummarySerializer

    def _build_summary(self):
        completed_statuses = [FoodRequestStatus.PICKED_UP, FoodRequestStatus.DELIVERED]

        total_requests = FoodRequest.objects.count()
        created_requests = FoodRequest.objects.filter(status=FoodRequestStatus.CREATED).count()
        accepted_requests = FoodRequest.objects.filter(status=FoodRequestStatus.ACCEPTED).count()
        picked_up_requests = FoodRequest.objects.filter(status=FoodRequestStatus.PICKED_UP).count()
        delivered_requests = FoodRequest.objects.filter(status=FoodRequestStatus.DELIVERED).count()

        edible_sum = (
            FoodRequest.objects
            .filter(status__in=completed_statuses, final_category=SuitabilityCategory.EDIBLE)
            .aggregate(total=Sum('weight_kg'))['total']
            or 0
        )
        recycling_sum = (
            FoodRequest.objects
            .filter(status__in=completed_statuses, final_category=SuitabilityCategory.RECYCLING)
            .aggregate(total=Sum('weight_kg'))['total']
            or 0
        )

        saved_edible_weight_kg = round(float(edible_sum), 2)
        recycled_weight_kg = round(float(recycling_sum), 2)
        total_processed_weight_kg = round(saved_edible_weight_kg + recycled_weight_kg, 2)

        active_volunteers_count = User.objects.filter(
            role=User.Role.VOLUNTEER,
            is_active=True,
        ).count()
        organizations_count = Organization.objects.filter(is_active=True).count()
        dropoff_points_count = DropoffPoint.objects.filter(is_active=True).count()

        return {
            'total_requests': total_requests,
            'created_requests': created_requests,
            'accepted_requests': accepted_requests,
            'picked_up_requests': picked_up_requests,
            'delivered_requests': delivered_requests,
            'saved_edible_weight_kg': saved_edible_weight_kg,
            'recycled_weight_kg': recycled_weight_kg,
            'total_processed_weight_kg': total_processed_weight_kg,
            'active_volunteers_count': active_volunteers_count,
            'organizations_count': organizations_count,
            'dropoff_points_count': dropoff_points_count,
        }

    @extend_schema(responses={200: StatsSummarySerializer})
    def list(self, request):
        return Response(self._build_summary())

    @extend_schema(responses={200: StatsSummarySerializer})
    @action(detail=False, methods=['get'], url_path='summary')
    def summary(self, request):
        return Response(self._build_summary())

    @extend_schema(responses={200: inline_serializer(
        name='RequestsByStatusItem',
        many=True,
        fields={'status': serializers.CharField(), 'count': serializers.IntegerField()},
    )})
    @action(detail=False, methods=['get'], url_path='requests-by-status')
    def requests_by_status(self, request):
        data = FoodRequest.objects.values('status').annotate(count=Count('id'))
        return Response(list(data))

    @extend_schema(responses={200: inline_serializer(
        name='RequestsByCategoryItem',
        many=True,
        fields={
            'final_category': serializers.CharField(),
            'count': serializers.IntegerField(),
            'total_weight_kg': serializers.DecimalField(max_digits=10, decimal_places=2),
        },
    )})
    @action(detail=False, methods=['get'], url_path='requests-by-category')
    def requests_by_category(self, request):
        data = FoodRequest.objects.values('final_category').annotate(
            count=Count('id'),
            total_weight_kg=Sum('weight_kg'),
        )
        return Response(list(data))
