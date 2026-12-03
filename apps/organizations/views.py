from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Q
from rest_framework import viewsets, status, serializers
from rest_framework.decorators import action
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

from apps.users.permissions import IsAdmin, IsManagerOrAdmin
from .models import Organization
from .serializers import (
    OrganizationSerializer,
    AdminOrganizationCreateSerializer,
    VolunteerCreateSerializer,
    VolunteerListSerializer,
)

User = get_user_model()


@extend_schema(tags=['Admin Organizations'])
class AdminOrganizationViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdmin]

    def get_queryset(self):
        return (
            Organization.objects
            .select_related('manager')
            .annotate(volunteers_count=Count('members', filter=Q(members__role=User.Role.VOLUNTEER)))
            .order_by('-created_at')
        )

    def get_serializer_class(self):
        if self.action == 'create':
            return AdminOrganizationCreateSerializer
        return OrganizationSerializer


@extend_schema(tags=['Organizations & Manager'])
class ManagerVolunteerViewSet(viewsets.ModelViewSet):
    permission_classes = [IsManagerOrAdmin]
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def _get_manager_organization(self):
        user = self.request.user
        if user.organization_id:
            return user.organization
        if hasattr(user, 'managed_organization') and user.managed_organization:
            return user.managed_organization
        return None

    def get_queryset(self):
        if getattr(self, 'swagger_fake_view', False):
            return User.objects.none()
        user = self.request.user
        qs = (
            User.objects
            .filter(role=User.Role.VOLUNTEER)
            .select_related('organization')
            .annotate(
                delivered_count=Count(
                    'assigned_food_requests',
                    filter=Q(assigned_food_requests__status='DELIVERED'),
                ),
                active_requests_count=Count(
                    'assigned_food_requests',
                    filter=Q(assigned_food_requests__status__in=['ACCEPTED', 'PICKED_UP']),
                ),
            )
            .order_by('-created_at')
        )
        if user.role == User.Role.ADMIN or user.is_superuser:
            org_id = self.request.query_params.get('organization')
            if org_id:
                qs = qs.filter(organization_id=org_id)
            return qs

        org = self._get_manager_organization()
        if not org:
            return qs.none()
        return qs.filter(organization=org)

    def get_serializer_class(self):
        if self.action == 'create':
            return VolunteerCreateSerializer
        return VolunteerListSerializer

    def create(self, request, *args, **kwargs):
        org = self._get_manager_organization()
        if not org and (request.user.role == User.Role.ADMIN or request.user.is_superuser):
            org_id = request.data.get('organization')
            if org_id:
                org = Organization.objects.filter(pk=org_id).first()

        if not org:
            raise serializers.ValidationError({'detail': 'У текущего менеджера не привязана волонтёрская организация.'})

        serializer = self.get_serializer(data=request.data, context={'request': request, 'organization': org})
        serializer.is_valid(raise_exception=True)
        volunteer = serializer.save()
        out = VolunteerListSerializer(volunteer)
        return Response(out.data, status=status.HTTP_201_CREATED)

    @extend_schema(request=None, responses={200: VolunteerListSerializer})
    @action(detail=True, methods=['patch'], url_path='revoke')
    @transaction.atomic
    def revoke(self, request, pk=None):
        volunteer = self.get_object()
        volunteer.is_active = False
        volunteer.is_verified = False
        volunteer.save(update_fields=['is_active', 'is_verified'])
        BlacklistedToken.objects.bulk_create(
            [BlacklistedToken(token=token) for token in OutstandingToken.objects.filter(user=volunteer)],
            ignore_conflicts=True,
        )
        return Response(VolunteerListSerializer(volunteer).data)

    @extend_schema(request=None, responses={200: VolunteerListSerializer})
    @action(detail=True, methods=['patch'], url_path='activate')
    def activate(self, request, pk=None):
        volunteer = self.get_object()
        volunteer.is_active = True
        volunteer.is_verified = True
        volunteer.save(update_fields=['is_active', 'is_verified'])
        return Response(VolunteerListSerializer(volunteer).data)

    @extend_schema(responses={200: OrganizationSerializer})
    @action(detail=False, methods=['get'], url_path='my-organization')
    def my_organization(self, request):
        org = self._get_manager_organization()
        if not org:
            return Response({'detail': 'Организация не найдена.'}, status=status.HTTP_404_NOT_FOUND)
        org_with_counts = (
            Organization.objects
            .filter(pk=org.pk)
            .annotate(volunteers_count=Count('members', filter=Q(members__role=User.Role.VOLUNTEER)))
            .first()
        )
        return Response(OrganizationSerializer(org_with_counts).data)
