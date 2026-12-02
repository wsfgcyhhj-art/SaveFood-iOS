from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Prefetch, Q, Sum
from django.db.models.functions import Coalesce
from django.urls import include, path
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, extend_schema_field, inline_serializer
from rest_framework import serializers, status, viewsets
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.routers import SimpleRouter
from rest_framework.views import APIView

from apps.dropoff_points.models import DropoffPoint, DropoffPointType, FacilityKind
from apps.dropoff_points.serializers import DropoffPointSerializer
from apps.impact.models import NotificationLog, PointsAdjustment
from apps.impact.services import notify
from apps.organizations.models import Organization
from apps.requests.ai_service import calculate_points_reward
from apps.requests.models import FoodRequest, FoodRequestStatus, REQUEST_CATEGORY_CHOICES
from apps.requests.serializers import FoodRequestPhotoSerializer
from apps.rewards.models import Reward, UserReward
from apps.users.permissions import IsAdminConsole

User = get_user_model()


class AdminConsolePagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = 'page_size'
    max_page_size = 100


def _parse_bool(value):
    if value is None or value == '':
        return None
    low = str(value).strip().lower()
    if low in ('1', 'true', 'yes'):
        return True
    if low in ('0', 'false', 'no'):
        return False
    return None


class AdminUserBriefSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ['id', 'full_name', 'email', 'phone', 'role', 'is_verified', 'is_active']


class PointsAdjustmentSerializer(serializers.ModelSerializer):
    admin_email = serializers.EmailField(source='admin.email', read_only=True, default=None)
    admin_name = serializers.CharField(source='admin.full_name', read_only=True, default='')

    class Meta:
        model = PointsAdjustment
        fields = [
            'id', 'delta', 'balance_before', 'balance_after',
            'reason', 'admin', 'admin_email', 'admin_name', 'created_at',
        ]
        read_only_fields = fields


class AdminFoodRequestSerializer(serializers.ModelSerializer):
    weight_kg = serializers.DecimalField(max_digits=7, decimal_places=2, min_value=Decimal('0.01'))
    final_category = serializers.ChoiceField(choices=REQUEST_CATEGORY_CHOICES)
    status = serializers.ChoiceField(choices=FoodRequestStatus.choices)
    photos = FoodRequestPhotoSerializer(many=True, read_only=True)
    donor_detail = AdminUserBriefSerializer(source='donor', read_only=True)
    volunteer_detail = AdminUserBriefSerializer(source='volunteer', read_only=True)
    dropoff_point_detail = DropoffPointSerializer(source='dropoff_point', read_only=True)

    class Meta:
        model = FoodRequest
        fields = [
            'id', 'donor', 'donor_detail', 'volunteer', 'volunteer_detail',
            'dropoff_point', 'dropoff_point_detail',
            'photo', 'photos', 'title', 'description', 'weight_kg', 'portions',
            'expiry_info', 'storage_conditions', 'pickup_time_window', 'contact_phone',
            'food_type', 'ai_category', 'final_category', 'ai_comment',
            'storage_requirement', 'safe_window_hours', 'estimated_portions',
            'points_reward', 'points_awarded',
            'latitude', 'longitude', 'address', 'status',
            'accepted_at', 'picked_up_at', 'delivered_at',
            'delivery_photo', 'delivery_lat', 'delivery_lng', 'delivery_distance_m', 'gps_verified',
            'created_at', 'updated_at',
        ]
        read_only_fields = [
            'id', 'donor', 'donor_detail', 'volunteer_detail', 'dropoff_point_detail',
            'photo', 'photos', 'ai_category', 'points_reward', 'points_awarded',
            'storage_requirement', 'safe_window_hours', 'estimated_portions',
            'accepted_at', 'picked_up_at', 'delivered_at',
            'delivery_photo', 'delivery_lat', 'delivery_lng', 'delivery_distance_m', 'gps_verified',
            'created_at', 'updated_at',
        ]

    def update(self, instance, validated_data):
        with transaction.atomic():
            food = FoodRequest.objects.select_for_update().select_related('donor').get(pk=instance.pk)
            old_status = food.status
            for attr, value in validated_data.items():
                setattr(food, attr, value)

            if not food.points_awarded and ('final_category' in validated_data or 'weight_kg' in validated_data):
                food.points_reward = (
                    0 if food.final_category == 'NOT_FOOD'
                    else calculate_points_reward(food.final_category, float(food.weight_kg))
                )

            now = timezone.now()
            if food.status == FoodRequestStatus.ACCEPTED and not food.accepted_at:
                food.accepted_at = now
            elif food.status == FoodRequestStatus.PICKED_UP and not food.picked_up_at:
                food.picked_up_at = now
            elif food.status == FoodRequestStatus.DELIVERED and not food.delivered_at:
                food.delivered_at = now

            food.save()

            if food.status == FoodRequestStatus.CANCELLED and old_status != FoodRequestStatus.CANCELLED:
                notify(
                    food.donor,
                    'CANCELLED',
                    f'Заявка #{food.pk} ({food.title or "партия еды"}) отменена модератором SaveFood.',
                    food,
                )
            return food


class AdminConsoleOrganizationSerializer(serializers.ModelSerializer):
    manager_email = serializers.EmailField(source='manager.email', read_only=True, default=None)
    manager_name = serializers.CharField(source='manager.full_name', read_only=True, default='')
    volunteers_count = serializers.IntegerField(read_only=True, default=0)
    new_manager_email = serializers.EmailField(write_only=True, required=False, allow_blank=True)
    new_manager_full_name = serializers.CharField(max_length=150, write_only=True, required=False, allow_blank=True)
    new_manager_password = serializers.CharField(write_only=True, required=False, allow_blank=True, min_length=8)

    class Meta:
        model = Organization
        fields = [
            'id', 'name', 'contact_phone', 'description',
            'manager', 'manager_email', 'manager_name',
            'new_manager_email', 'new_manager_full_name', 'new_manager_password',
            'is_verified', 'is_active', 'volunteers_count', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'manager_email', 'manager_name', 'volunteers_count', 'created_at', 'updated_at']
        extra_kwargs = {
            'contact_phone': {'required': False, 'allow_blank': True, 'default': ''},
            'manager': {'required': False, 'allow_null': True},
        }

    def validate(self, attrs):
        manager = attrs.get('manager')
        new_email = (attrs.get('new_manager_email') or '').strip()
        if manager and new_email:
            raise serializers.ValidationError({'manager': 'Выберите существующего менеджера или создайте нового, не оба сразу.'})
        if manager:
            qs = Organization.objects.filter(manager=manager)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({'manager': 'Этот пользователь уже назначен менеджером другой организации.'})
        if new_email:
            if User.objects.filter(email=new_email).exists():
                raise serializers.ValidationError({'new_manager_email': 'Пользователь с таким email уже существует.'})
            if not (attrs.get('new_manager_password') or '').strip():
                raise serializers.ValidationError({'new_manager_password': 'Укажите пароль нового менеджера (минимум 8 символов).'})
        return attrs

    def _sync_manager(self, org, manager):
        if not manager:
            return
        fields = []
        if manager.organization_id != org.pk:
            manager.organization = org
            fields.append('organization')
        if not manager.is_verified:
            manager.is_verified = True
            fields.append('is_verified')
        if manager.role not in (User.Role.ADMIN, User.Role.MANAGER):
            manager.role = User.Role.MANAGER
            fields.append('role')
        if fields:
            manager.save(update_fields=fields)

    def create(self, validated_data):
        new_email = (validated_data.pop('new_manager_email', '') or '').strip()
        new_name = (validated_data.pop('new_manager_full_name', '') or '').strip()
        new_password = validated_data.pop('new_manager_password', '') or ''
        manager = validated_data.get('manager')

        with transaction.atomic():
            org = Organization.objects.create(**validated_data)
            if new_email:
                manager = User.objects.create_user(
                    email=new_email,
                    full_name=new_name or org.name,
                    password=new_password,
                    phone=org.contact_phone,
                    role=User.Role.MANAGER,
                    organization=org,
                    is_verified=True,
                    is_email_verified=True,
                    is_active=True,
                )
                org.manager = manager
                org.save(update_fields=['manager'])
            elif manager:
                self._sync_manager(org, manager)
            return org

    def update(self, instance, validated_data):
        validated_data.pop('new_manager_email', None)
        validated_data.pop('new_manager_full_name', None)
        validated_data.pop('new_manager_password', None)
        with transaction.atomic():
            org = Organization.objects.select_for_update().get(pk=instance.pk)
            for attr, value in validated_data.items():
                setattr(org, attr, value)
            org.save()
            if 'manager' in validated_data and org.manager:
                self._sync_manager(org, org.manager)
            return org


class AdminConsoleUserSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(required=False)
    password = serializers.CharField(write_only=True, required=False, min_length=8)
    organization_name = serializers.CharField(source='organization.name', read_only=True, default='')
    telegram_connected = serializers.SerializerMethodField()
    deliveries_count = serializers.IntegerField(read_only=True, default=0)
    donated_count = serializers.IntegerField(read_only=True, default=0)
    points_delta = serializers.IntegerField(write_only=True, required=False)
    points_reason = serializers.CharField(max_length=255, write_only=True, required=False, allow_blank=True)
    recent_adjustments = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id', 'email', 'password', 'full_name', 'phone', 'role',
            'organization', 'organization_name',
            'points_balance', 'points_delta', 'points_reason', 'recent_adjustments',
            'is_verified', 'is_active', 'is_email_verified', 'is_staff',
            'telegram_connected', 'deliveries_count', 'donated_count', 'created_at',
        ]
        read_only_fields = [
            'id', 'organization_name', 'is_staff',
            'telegram_connected', 'deliveries_count', 'donated_count',
            'recent_adjustments', 'created_at',
        ]

    def get_telegram_connected(self, obj) -> bool:
        return bool(obj.telegram_chat_id)

    @extend_schema_field(PointsAdjustmentSerializer(many=True))
    def get_recent_adjustments(self, obj):
        rows = getattr(obj, '_prefetched_adjustments', None)
        if rows is None:
            rows = obj.points_adjustments.select_related('admin')[:5]
        else:
            rows = rows[:5]
        return PointsAdjustmentSerializer(rows, many=True).data

    def validate(self, attrs):
        if self.instance is None:
            email = (attrs.get('email') or '').strip().lower()
            if not email:
                raise serializers.ValidationError({'email': 'Укажите email пользователя.'})
            if User.objects.filter(email__iexact=email).exists():
                raise serializers.ValidationError({'email': 'Пользователь с таким email уже существует.'})
            attrs['email'] = email
            if not attrs.get('password'):
                raise serializers.ValidationError({'password': 'Укажите пароль (минимум 8 символов).'})
            return attrs

        attrs.pop('email', None)
        request = self.context.get('request')
        actor = getattr(request, 'user', None)
        if self.instance and actor and self.instance.pk == actor.pk:
            if attrs.get('is_active') is False:
                raise serializers.ValidationError({'is_active': 'Нельзя заблокировать собственный аккаунт администратора.'})
            if 'role' in attrs and attrs['role'] != User.Role.ADMIN:
                raise serializers.ValidationError({'role': 'Нельзя снять роль администратора с собственного аккаунта.'})

        has_delta = 'points_delta' in attrs
        has_balance = 'points_balance' in attrs
        if has_delta and has_balance:
            raise serializers.ValidationError({'points_delta': 'Укажите либо points_delta, либо points_balance.'})

        reason = (attrs.get('points_reason') or '').strip()
        if has_delta and attrs['points_delta'] != 0 and not reason:
            raise serializers.ValidationError({'points_reason': 'Укажите причину корректировки баллов.'})
        if has_balance and self.instance and attrs['points_balance'] != self.instance.points_balance and not reason:
            raise serializers.ValidationError({'points_reason': 'Укажите причину корректировки баллов.'})
        return attrs

    def create(self, validated_data):
        password = validated_data.pop('password')
        validated_data.pop('points_delta', None)
        validated_data.pop('points_reason', None)
        role = validated_data.get('role', User.Role.DONOR)
        validated_data.setdefault('is_email_verified', True)
        validated_data.setdefault('is_active', True)
        validated_data.setdefault('is_verified', role != User.Role.DONOR)
        if role == User.Role.ADMIN:
            validated_data['is_staff'] = True
        return User.objects.create_user(password=password, **validated_data)

    def update(self, instance, validated_data):
        password = validated_data.pop('password', None)
        delta = validated_data.pop('points_delta', None)
        target_balance = validated_data.pop('points_balance', None)
        reason = (validated_data.pop('points_reason', '') or '').strip()
        actor = getattr(self.context.get('request'), 'user', None)

        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=instance.pk)
            before = user.points_balance

            if delta is not None and delta != 0:
                after = before + delta
                if after < 0:
                    raise serializers.ValidationError({'points_delta': 'Баланс баллов не может быть отрицательным.'})
                user.points_balance = after
                PointsAdjustment.objects.create(
                    user=user,
                    admin=actor,
                    delta=delta,
                    balance_before=before,
                    balance_after=after,
                    reason=reason,
                )
            elif target_balance is not None and target_balance != before:
                if target_balance < 0:
                    raise serializers.ValidationError({'points_balance': 'Баланс баллов не может быть отрицательным.'})
                user.points_balance = target_balance
                PointsAdjustment.objects.create(
                    user=user,
                    admin=actor,
                    delta=target_balance - before,
                    balance_before=before,
                    balance_after=target_balance,
                    reason=reason,
                )

            for attr, value in validated_data.items():
                setattr(user, attr, value)
            if password:
                user.set_password(password)
            user.save()
            return user


class AdminDropoffPointSerializer(serializers.ModelSerializer):
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=Decimal('-90'), max_value=Decimal('90'))
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=Decimal('-180'), max_value=Decimal('180'))
    daily_limit_kg = serializers.DecimalField(
        max_digits=9, decimal_places=2, min_value=Decimal('0'), required=False, allow_null=True,
    )
    lat = serializers.DecimalField(source='latitude', max_digits=9, decimal_places=6, read_only=True)
    lng = serializers.DecimalField(source='longitude', max_digits=9, decimal_places=6, read_only=True)
    is_farmer_point = serializers.SerializerMethodField()
    requests_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = DropoffPoint
        fields = [
            'id', 'name', 'type', 'facility_kind', 'address',
            'latitude', 'longitude', 'lat', 'lng', 'daily_limit_kg',
            'contact_phone', 'working_hours', 'is_active',
            'is_farmer_point', 'requests_count', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'lat', 'lng', 'is_farmer_point', 'requests_count', 'created_at', 'updated_at']
        extra_kwargs = {
            'type': {'required': False},
            'facility_kind': {'required': False},
        }

    def get_is_farmer_point(self, obj) -> bool:
        return hasattr(obj, 'farmer_profile')

    def to_internal_value(self, data):
        mutable = data.copy() if hasattr(data, 'copy') else dict(data)
        if 'lat' in mutable and 'latitude' not in mutable:
            mutable['latitude'] = mutable['lat']
        if 'lng' in mutable and 'longitude' not in mutable:
            mutable['longitude'] = mutable['lng']
        if mutable.get('daily_limit_kg') == '':
            mutable['daily_limit_kg'] = None
        return super().to_internal_value(mutable)

    def validate(self, attrs):
        kind = attrs.get('facility_kind')
        point_type = attrs.get('type')
        if kind:
            if kind == FacilityKind.SMART_BOX:
                attrs['type'] = DropoffPointType.SMART_BOX
            elif kind == FacilityKind.SHELTER:
                attrs['type'] = DropoffPointType.EDIBLE
            else:
                attrs['type'] = DropoffPointType.RECYCLING
        elif point_type and not self.instance:
            if point_type == DropoffPointType.SMART_BOX:
                attrs['facility_kind'] = FacilityKind.SMART_BOX
            elif point_type == DropoffPointType.EDIBLE:
                attrs['facility_kind'] = FacilityKind.SHELTER
            else:
                attrs['facility_kind'] = FacilityKind.FARM
        elif not kind and not point_type and not self.instance:
            attrs['facility_kind'] = FacilityKind.SHELTER
            attrs['type'] = DropoffPointType.EDIBLE
        return attrs

    def update(self, instance, validated_data):
        with transaction.atomic():
            point = super().update(instance, validated_data)
            if 'daily_limit_kg' in validated_data and validated_data['daily_limit_kg'] is not None and hasattr(point, 'farmer_profile'):
                fp = point.farmer_profile
                fp.daily_limit_kg = validated_data['daily_limit_kg']
                fp.save(update_fields=['daily_limit_kg', 'updated_at'])
            return point


class AdminRewardSerializer(serializers.ModelSerializer):
    points_cost = serializers.IntegerField(min_value=1)
    stock_quantity = serializers.IntegerField(min_value=0, required=False, allow_null=True)
    redemptions_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Reward
        fields = [
            'id', 'sponsor_name', 'title', 'description',
            'points_cost', 'image', 'image_url',
            'stock_quantity', 'is_active', 'redemptions_count',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'redemptions_count', 'created_at', 'updated_at']

    def to_internal_value(self, data):
        mutable = data.copy() if hasattr(data, 'copy') else dict(data)
        if mutable.get('stock_quantity') == '':
            mutable['stock_quantity'] = None
        return super().to_internal_value(mutable)


@extend_schema(tags=['Admin Command Center'])
class AdminConsoleOverviewView(APIView):
    permission_classes = [IsAdminConsole]

    @extend_schema(responses={200: inline_serializer(name='AdminOverviewResponse', fields={
        'saved_edible_kg': serializers.FloatField(),
        'recycled_kg': serializers.FloatField(),
        'co2_prevented_kg': serializers.FloatField(),
        'users_total': serializers.IntegerField(),
        'users_by_role': serializers.DictField(child=serializers.IntegerField()),
        'requests_total': serializers.IntegerField(),
        'requests_active': serializers.IntegerField(),
        'requests_completed': serializers.IntegerField(),
        'requests_cancelled': serializers.IntegerField(),
        'requests_by_status': serializers.DictField(child=serializers.IntegerField()),
        'coupons_issued': serializers.IntegerField(),
        'coupons_used': serializers.IntegerField(),
        'active_rewards_count': serializers.IntegerField(),
        'organizations_count': serializers.IntegerField(),
        'dropoff_points_count': serializers.IntegerField(),
        'food_distribution': serializers.DictField(),
        'top_volunteers': serializers.ListField(child=serializers.DictField()),
        'recent_notifications': serializers.ListField(child=serializers.DictField()),
    })})
    def get(self, request):
        completed = [FoodRequestStatus.PICKED_UP, FoodRequestStatus.DELIVERED]
        active = [FoodRequestStatus.CREATED, FoodRequestStatus.ACCEPTED, FoodRequestStatus.PICKED_UP]

        edible_sum = (
            FoodRequest.objects
            .filter(status__in=completed, final_category='EDIBLE')
            .aggregate(total=Coalesce(Sum('weight_kg'), Decimal('0.00')))['total']
        )
        recycling_sum = (
            FoodRequest.objects
            .filter(status__in=completed, final_category='RECYCLING')
            .aggregate(total=Coalesce(Sum('weight_kg'), Decimal('0.00')))['total']
        )
        saved_edible_kg = round(float(edible_sum), 2)
        recycled_kg = round(float(recycling_sum), 2)
        co2_prevented_kg = round(saved_edible_kg * 2.5, 2)

        role_counts = {row['role']: row['count'] for row in User.objects.values('role').annotate(count=Count('id'))}
        business_count = role_counts.get('business', 0)
        users_by_role = {
            'donor': role_counts.get('donor', 0),
            'volunteer': role_counts.get('volunteer', 0),
            'manager': role_counts.get('manager', 0),
            'business': business_count,
            'b2b': business_count,
            'farmer': role_counts.get('farmer', 0),
            'admin': role_counts.get('admin', 0),
        }
        users_total = sum(role_counts.values())

        status_counts = {row['status']: row['count'] for row in FoodRequest.objects.values('status').annotate(count=Count('id'))}
        requests_total = sum(status_counts.values())
        requests_active = sum(status_counts.get(s, 0) for s in active)
        requests_completed = status_counts.get(FoodRequestStatus.DELIVERED, 0)
        requests_cancelled = status_counts.get(FoodRequestStatus.CANCELLED, 0)

        non_cancelled = FoodRequest.objects.exclude(status=FoodRequestStatus.CANCELLED).exclude(final_category='NOT_FOOD')
        shelters_agg = non_cancelled.filter(final_category='EDIBLE').exclude(donor__role='business').aggregate(
            kg=Coalesce(Sum('weight_kg'), Decimal('0.00')), count=Count('id'),
        )
        recycling_agg = non_cancelled.filter(final_category='RECYCLING').aggregate(
            kg=Coalesce(Sum('weight_kg'), Decimal('0.00')), count=Count('id'),
        )
        b2b_agg = non_cancelled.filter(final_category='EDIBLE', donor__role='business').aggregate(
            kg=Coalesce(Sum('weight_kg'), Decimal('0.00')), count=Count('id'),
        )

        top_volunteers_qs = (
            User.objects
            .filter(role=User.Role.VOLUNTEER)
            .select_related('organization')
            .annotate(
                deliveries_count=Count('assigned_food_requests', filter=Q(assigned_food_requests__status='DELIVERED')),
                saved_kg=Coalesce(
                    Sum('assigned_food_requests__weight_kg', filter=Q(assigned_food_requests__status__in=completed)),
                    Decimal('0.00'),
                ),
            )
            .order_by('-deliveries_count', '-saved_kg', 'id')[:5]
        )
        top_volunteers = [
            {
                'id': v.pk,
                'full_name': v.full_name or v.email,
                'email': v.email,
                'organization_name': v.organization.name if v.organization else '',
                'deliveries_count': v.deliveries_count,
                'saved_kg': round(float(v.saved_kg), 2),
                'is_verified': v.is_verified,
            }
            for v in top_volunteers_qs
        ]

        logs_qs = NotificationLog.objects.select_related('user', 'food_request').order_by('-created_at')[:15]
        recent_notifications = [
            {
                'id': log.pk,
                'event': log.event,
                'text': log.text,
                'status': log.status,
                'error': log.error,
                'food_request_id': log.food_request_id,
                'user_name': log.user.full_name or log.user.email,
                'user_email': log.user.email,
                'user_role': log.user.role,
                'created_at': log.created_at,
            }
            for log in logs_qs
        ]

        return Response({
            'saved_edible_kg': saved_edible_kg,
            'recycled_kg': recycled_kg,
            'co2_prevented_kg': co2_prevented_kg,
            'users_total': users_total,
            'users_by_role': users_by_role,
            'requests_total': requests_total,
            'requests_active': requests_active,
            'requests_completed': requests_completed,
            'requests_cancelled': requests_cancelled,
            'requests_by_status': status_counts,
            'coupons_issued': UserReward.objects.count(),
            'coupons_used': UserReward.objects.filter(is_used=True).count(),
            'active_rewards_count': Reward.objects.filter(is_active=True).count(),
            'organizations_count': Organization.objects.count(),
            'dropoff_points_count': DropoffPoint.objects.filter(is_active=True).count(),
            'food_distribution': {
                'shelters_kg': round(float(shelters_agg['kg']), 2),
                'shelters_count': shelters_agg['count'],
                'recycling_kg': round(float(recycling_agg['kg']), 2),
                'recycling_count': recycling_agg['count'],
                'b2b_kg': round(float(b2b_agg['kg']), 2),
                'b2b_count': b2b_agg['count'],
            },
            'top_volunteers': top_volunteers,
            'recent_notifications': recent_notifications,
        })


@extend_schema(tags=['Admin Command Center'])
class AdminConsoleRequestViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdminConsole]
    serializer_class = AdminFoodRequestSerializer
    pagination_class = AdminConsolePagination
    http_method_names = ['get', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        qs = (
            FoodRequest.objects
            .select_related('donor', 'volunteer', 'dropoff_point')
            .prefetch_related('photos')
            .order_by('-created_at')
        )
        req_status = (self.request.query_params.get('status') or '').strip().upper()
        if req_status in FoodRequestStatus.values:
            qs = qs.filter(status=req_status)

        category = (self.request.query_params.get('category') or '').strip().upper()
        if category == 'NOT_FOOD':
            qs = qs.filter(Q(final_category='NOT_FOOD') | Q(ai_category='NOT_FOOD'))
        elif category in ('EDIBLE', 'RECYCLING'):
            qs = qs.filter(final_category=category)

        search = (self.request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(
                Q(title__icontains=search)
                | Q(description__icontains=search)
                | Q(address__icontains=search)
                | Q(contact_phone__icontains=search)
                | Q(food_type__icontains=search)
                | Q(donor__full_name__icontains=search)
                | Q(donor__email__icontains=search)
            )
        return qs


@extend_schema(tags=['Admin Command Center'])
class AdminConsoleOrganizationViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdminConsole]
    serializer_class = AdminConsoleOrganizationSerializer
    pagination_class = AdminConsolePagination
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        qs = (
            Organization.objects
            .select_related('manager')
            .annotate(volunteers_count=Count('members', filter=Q(members__role=User.Role.VOLUNTEER)))
            .order_by('-created_at')
        )
        verified = _parse_bool(self.request.query_params.get('is_verified'))
        if verified is not None:
            qs = qs.filter(is_verified=verified)
        search = (self.request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(contact_phone__icontains=search)
                | Q(description__icontains=search)
                | Q(manager__full_name__icontains=search)
                | Q(manager__email__icontains=search)
            )
        return qs


@extend_schema(tags=['Admin Command Center'])
class AdminConsoleUserViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdminConsole]
    serializer_class = AdminConsoleUserSerializer
    pagination_class = AdminConsolePagination
    http_method_names = ['get', 'post', 'patch', 'head', 'options']

    def get_queryset(self):
        qs = (
            User.objects
            .select_related('organization')
            .prefetch_related(
                Prefetch(
                    'points_adjustments',
                    queryset=PointsAdjustment.objects.select_related('admin').order_by('-created_at'),
                    to_attr='_prefetched_adjustments',
                )
            )
            .annotate(
                deliveries_count=Count(
                    'assigned_food_requests',
                    filter=Q(assigned_food_requests__status='DELIVERED'),
                    distinct=True,
                ),
                donated_count=Count('donated_food_requests', distinct=True),
            )
            .order_by('-created_at')
        )
        role = (self.request.query_params.get('role') or '').strip().lower()
        if role == 'b2b':
            role = 'business'
        if role in User.Role.values:
            qs = qs.filter(role=role)

        is_active = _parse_bool(self.request.query_params.get('is_active'))
        if is_active is not None:
            qs = qs.filter(is_active=is_active)

        is_verified = _parse_bool(self.request.query_params.get('is_verified'))
        if is_verified is not None:
            qs = qs.filter(is_verified=is_verified)

        org_id = (self.request.query_params.get('organization') or '').strip()
        if org_id.isdigit():
            qs = qs.filter(organization_id=int(org_id))

        search = (self.request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(
                Q(full_name__icontains=search)
                | Q(email__icontains=search)
                | Q(phone__icontains=search)
            )
        return qs


@extend_schema(tags=['Admin Command Center'])
class AdminConsoleDropoffPointViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdminConsole]
    serializer_class = AdminDropoffPointSerializer
    pagination_class = AdminConsolePagination
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        qs = (
            DropoffPoint.objects
            .select_related('farmer_profile')
            .annotate(requests_count=Count('food_requests'))
            .order_by('-created_at')
        )
        point_type = (self.request.query_params.get('type') or '').strip().upper()
        if point_type in DropoffPointType.values:
            qs = qs.filter(type=point_type)

        kind = (self.request.query_params.get('facility_kind') or '').strip().lower()
        if kind in FacilityKind.values:
            qs = qs.filter(facility_kind=kind)

        is_active = _parse_bool(self.request.query_params.get('is_active'))
        if is_active is not None:
            qs = qs.filter(is_active=is_active)

        search = (self.request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(Q(name__icontains=search) | Q(address__icontains=search))
        return qs


@extend_schema(tags=['Admin Command Center'])
class AdminConsoleRewardViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdminConsole]
    serializer_class = AdminRewardSerializer
    pagination_class = AdminConsolePagination
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        qs = Reward.objects.annotate(redemptions_count=Count('redemptions')).order_by('-created_at')
        is_active = _parse_bool(self.request.query_params.get('is_active'))
        if is_active is not None:
            qs = qs.filter(is_active=is_active)
        search = (self.request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(
                Q(title__icontains=search)
                | Q(sponsor_name__icontains=search)
                | Q(description__icontains=search)
            )
        return qs


router = SimpleRouter()
router.register('requests', AdminConsoleRequestViewSet, basename='admin-console-requests')
router.register('organizations', AdminConsoleOrganizationViewSet, basename='admin-console-organizations')
router.register('users', AdminConsoleUserViewSet, basename='admin-console-users')
router.register('dropoff-points', AdminConsoleDropoffPointViewSet, basename='admin-console-dropoff-points')
router.register('rewards', AdminConsoleRewardViewSet, basename='admin-console-rewards')

admin_console_urlpatterns = [
    path('overview/', AdminConsoleOverviewView.as_view(), name='admin-console-overview'),
    path('', include(router.urls)),
]
