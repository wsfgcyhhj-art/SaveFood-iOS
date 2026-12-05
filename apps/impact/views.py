from datetime import timedelta
import hashlib
import json
import secrets
from decimal import Decimal
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction, IntegrityError
from django.db.models import Sum
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema, inline_serializer, OpenApiParameter
from apps.dropoff_points.models import DropoffPoint
from apps.requests.models import FoodRequest
from apps.requests.serializers import FoodRequestSerializer
from .models import Badge, UserBadge, NotificationLog, BusinessProfile, FarmerProfile, FarmerReceipt, POSSync, VolunteerPatronage
from .serializers import (BusinessSerializer, BatchSerializer, POSInputSerializer,
                          FarmerSerializer, ReceiveSerializer, POSOutputSerializer,
                          QuickBoxSerializer, PatronageToggleSerializer)
from apps.base.fields import LIABILITY_REQUIRED
from .services import (award_badges, key_hash, new_pos_key, create_batch, notify,
                       B2B_QUICK_BOX_PRESETS, BISHKEK_DISTRICTS)
from .authentication import POSKeyAuthentication

User = get_user_model()


def require_role(user, role):
    if user.role != role:
        raise PermissionDenied('Недоступно для вашей роли.')


@extend_schema(tags=['Achievements & Badges'])
class AchievementView(APIView):
    permission_classes = [IsAuthenticated]
    @extend_schema(responses={200: inline_serializer(name='AchievementResponse', fields={
        'metrics': serializers.DictField(),
        'badges': serializers.ListField(child=serializers.DictField()),
    })})
    def get(self, request):
        values = award_badges(request.user)
        owned = dict(UserBadge.objects.filter(user=request.user).values_list('badge_id', 'awarded_at'))
        return Response({'metrics': values, 'badges': [dict(id=b.pk, name=b.name, icon=b.icon,
            description=b.description, target=b.target, current=values.get(b.metric, 0),
            progress=min(100, round(float(values.get(b.metric, 0)/b.target)*100)) if b.target else 100,
            earned=b.pk in owned, awarded_at=owned.get(b.pk)) for b in Badge.objects.all()]})


@extend_schema(tags=['Achievements & Badges'])
class LeaderboardView(APIView):
    permission_classes = [AllowAny]
    @extend_schema(responses={200: inline_serializer(name='LeaderboardEntry', many=True, fields={
        'name': serializers.CharField(),
        'role': serializers.CharField(),
        'saved_kg': serializers.DecimalField(max_digits=10, decimal_places=2),
    })})
    def get(self, request):
        food = FoodRequest.objects.filter(status__in=['PICKED_UP', 'DELIVERED'], final_category='EDIBLE')
        totals = {}
        for field in ['donor_id', 'volunteer_id']:
            rows = food.exclude(**{field: None})
            if field == 'volunteer_id':
                from django.db.models import F
                rows = rows.exclude(donor_id=F('volunteer_id'))
            for row in rows.values(field).annotate(kg=Sum('weight_kg')):
                totals[row[field]] = totals.get(row[field], Decimal(0)) + row['kg']
        users = {u.pk: u for u in User.objects.filter(pk__in=totals, is_active=True)}
        return Response([{'name': users[pk].full_name or 'Спасатель еды', 'role': users[pk].role, 'saved_kg': kg}
            for pk, kg in sorted(totals.items(), key=lambda x: (-x[1], x[0])) if pk in users][:10])


@extend_schema(tags=['Telegram'])
class TelegramLinkView(APIView):
    permission_classes = [IsAuthenticated]
    _response_schema = inline_serializer(name='TelegramLinkResponse', fields={
        'connected': serializers.BooleanField(),
        'bot_configured': serializers.BooleanField(),
        'url': serializers.CharField(allow_null=True),
        'expires_at': serializers.DateTimeField(allow_null=True),
        'notifications': serializers.ListField(child=serializers.DictField()),
    })

    @extend_schema(responses={200: _response_schema})
    def get(self, request):
        u = request.user
        url = (f'https://t.me/{settings.TELEGRAM_BOT_USERNAME}?start={u.telegram_link_code}'
               if settings.TELEGRAM_BOT_USERNAME and u.telegram_link_code and u.telegram_link_expires_at
               and u.telegram_link_expires_at > timezone.now() else None)
        logs = NotificationLog.objects.filter(user=u)[:20]
        return Response({'connected': bool(u.telegram_chat_id), 'bot_configured': bool(settings.TELEGRAM_BOT_TOKEN),
            'url': url, 'expires_at': u.telegram_link_expires_at,
            'notifications': [{'event': l.event, 'text': l.recipient_text, 'status': l.status, 'error': l.error,
                               'created_at': l.created_at} for l in logs]})

    @extend_schema(request=None, responses={200: _response_schema})
    def post(self, request):
        with transaction.atomic():
            u = User.objects.select_for_update().get(pk=request.user.pk)
            u.telegram_link_code = secrets.token_urlsafe(24)
            u.telegram_link_expires_at = timezone.now()+timedelta(minutes=15)
            u.save(update_fields=['telegram_link_code', 'telegram_link_expires_at'])
        request.user = u
        return self.get(request)

    @extend_schema(request=None, responses={204: None})
    def delete(self, request):
        User.objects.filter(pk=request.user.pk).update(telegram_chat_id=None,
            telegram_link_code=None, telegram_link_expires_at=None)
        return Response(status=204)


class TelegramWebhookView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    @extend_schema(exclude=True)
    def post(self, request):
        supplied = request.headers.get('X-Telegram-Bot-Api-Secret-Token', '')
        if not settings.TELEGRAM_WEBHOOK_SECRET or not secrets.compare_digest(supplied, settings.TELEGRAM_WEBHOOK_SECRET):
            raise PermissionDenied('Неверный секрет webhook.')
        if not isinstance(request.data, dict) or not isinstance(request.data.get('message', {}), dict):
            raise serializers.ValidationError('Неверный Telegram update.')
        message = request.data.get('message', {})
        if not all(isinstance(message.get(k, {}), dict) for k in ['chat', 'from']) or not isinstance(message.get('text', ''), str):
            raise serializers.ValidationError('Неверный Telegram message.')
        chat, sender = message.get('chat', {}), message.get('from', {})
        command = message.get('text', '').split()
        if chat.get('type') != 'private' or not chat.get('id') or chat.get('id') != sender.get('id'):
            return Response({'ok': True})
        if len(command) != 2 or command[0].split('@')[0] != '/start':
            return Response({'ok': True})
        try:
            with transaction.atomic():
                u = User.objects.select_for_update().filter(telegram_link_code=command[1],
                    telegram_link_expires_at__gt=timezone.now(), is_active=True).first()
                if u and not User.objects.exclude(pk=u.pk).filter(telegram_chat_id=str(chat['id'])).exists():
                    u.telegram_chat_id = str(chat['id'])
                    u.telegram_link_code = None
                    u.telegram_link_expires_at = None
                    u.save(update_fields=['telegram_chat_id', 'telegram_link_code', 'telegram_link_expires_at'])
                    notify(u, 'LINKED', 'Telegram подключён к SaveFood. Вы будете получать уведомления о заявках.')
        except IntegrityError:
            # A concurrent /start may have already linked this chat to another account.
            pass
        return Response({'ok': True})


@extend_schema(tags=['B2B & ESG'])
class BusinessViewSet(viewsets.GenericViewSet):
    permission_classes = [IsAuthenticated]
    serializer_class = BusinessSerializer

    def profile(self):
        require_role(self.request.user, 'business')
        return BusinessProfile.objects.get_or_create(user=self.request.user,
            defaults={'name': self.request.user.full_name or 'Моё заведение'})[0]

    @action(detail=False, methods=['get', 'patch'], url_path='profile')
    def settings_profile(self, request):
        profile = self.profile()
        if request.method == 'PATCH':
            s = BusinessSerializer(profile, data=request.data, partial=True)
            s.is_valid(raise_exception=True)
            s.save()
        return Response(BusinessSerializer(profile).data)

    @extend_schema(request=BatchSerializer, responses={201: FoodRequestSerializer})
    @action(detail=False, methods=['post'])
    @transaction.atomic
    def batches(self, request):
        profile = self.profile()
        s = BatchSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        values = dict(s.validated_data, address=profile.address, latitude=profile.latitude, longitude=profile.longitude)
        values.setdefault('pickup_time_window', f'{profile.pickup_time:%H:%M} (Бишкек)')
        food = create_batch(request.user, values)
        return Response(FoodRequestSerializer(food, context={'request': request}).data, status=201)

    @extend_schema(
        methods=['POST'],
        request=None,
        responses={200: inline_serializer(name='POSKeyCreateResponse', fields={
            'key': serializers.CharField(),
            'hint': serializers.CharField(),
        })},
    )
    @extend_schema(
        methods=['DELETE'],
        request=None,
        responses={200: inline_serializer(name='POSKeyRevokeResponse', fields={
            'revoked': serializers.BooleanField(),
        })},
    )
    @action(detail=False, methods=['post', 'delete'], url_path='pos-key')
    @transaction.atomic
    def pos_key(self, request):
        self.profile()
        profile = BusinessProfile.objects.select_for_update().get(user=request.user)
        if request.method == 'DELETE':
            profile.pos_key_hash, profile.pos_key_hint = '', ''
            profile.save(update_fields=['pos_key_hash', 'pos_key_hint'])
            return Response({'revoked': True})
        return Response({'key': new_pos_key(profile), 'hint': profile.pos_key_hint})

    @extend_schema(request=QuickBoxSerializer, responses={201: FoodRequestSerializer})
    @action(detail=False, methods=['post'], url_path='quick-box')
    @transaction.atomic
    def quick_box(self, request):
        profile = self.profile()
        s = QuickBoxSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        preset = dict(B2B_QUICK_BOX_PRESETS[s.validated_data['preset']])
        preset.update(
            sender_liability_accepted=s.validated_data['sender_liability_accepted'],
            address=profile.address,
            latitude=profile.latitude,
            longitude=profile.longitude,
            pickup_time_window=f'{profile.pickup_time:%H:%M} (Бишкек · Бокс конца смены)',
        )
        food = create_batch(request.user, preset)
        return Response(FoodRequestSerializer(food, context={'request': request}).data, status=201)

    @extend_schema(responses={200: inline_serializer(name='B2BAnalyticsResponse', fields={
        'name': serializers.CharField(),
        'saved_kg': serializers.DecimalField(max_digits=10, decimal_places=2),
        'recycled_kg': serializers.DecimalField(max_digits=10, decimal_places=2),
        'co2_kg': serializers.DecimalField(max_digits=10, decimal_places=2),
        'co2_factor': serializers.CharField(),
        'shipments': serializers.IntegerField(),
        'issued_on': serializers.DateField(),
        'certificate_id': serializers.CharField(),
        'food_value_saved_kgs': serializers.IntegerField(),
        'waste_disposal_saved_kgs': serializers.IntegerField(),
        'total_savings_kgs': serializers.IntegerField(),
        'savings_formula': serializers.CharField(),
        'category_breakdown': serializers.ListField(child=serializers.DictField()),
    })})
    @action(detail=False, methods=['get'])
    def analytics(self, request):
        profile = self.profile()
        foods = FoodRequest.objects.filter(donor=request.user, status__in=['PICKED_UP', 'DELIVERED'])
        saved = foods.filter(final_category='EDIBLE').aggregate(n=Sum('weight_kg'))['n'] or Decimal(0)
        recycled = foods.filter(final_category='RECYCLING').aggregate(n=Sum('weight_kg'))['n'] or Decimal(0)
        all_non_cancelled = FoodRequest.objects.filter(donor=request.user).exclude(status='CANCELLED')
        food_value_saved_kgs = int(round(float(saved) * 380))
        waste_disposal_saved_kgs = int(round(float(saved + recycled) * 18))
        total_savings_kgs = food_value_saved_kgs + waste_disposal_saved_kgs
        kind_labels = {
            'hot_meals': 'Горячие блюда',
            'bakery': 'Выпечка и десерты',
            'salads': 'Салаты и закуски',
            'ingredients': 'Продукты и ингредиенты',
            'recycling': 'Органика для фермы',
        }
        breakdown_rows = {}
        for row in all_non_cancelled.values('food_type', 'final_category').annotate(kg=Sum('weight_kg')):
            raw_key = row['food_type'] if row['food_type'] in kind_labels else ('recycling' if row['final_category'] == 'RECYCLING' else 'hot_meals')
            kg_val = float(row['kg'] or 0)
            entry = breakdown_rows.setdefault(raw_key, {'key': raw_key, 'label': kind_labels[raw_key], 'kg': 0.0, 'value_kgs': 0})
            entry['kg'] = round(entry['kg'] + kg_val, 2)
            rate = 18 if raw_key == 'recycling' else 398
            entry['value_kgs'] = int(round(entry['kg'] * rate))
        category_breakdown = sorted(breakdown_rows.values(), key=lambda x: -x['kg'])
        return Response({
            'name': profile.name,
            'saved_kg': saved,
            'recycled_kg': recycled,
            'co2_kg': saved * Decimal('2.5'),
            'co2_factor': '2.5 кг CO₂/кг; демонстрационная оценка',
            'shipments': foods.count(),
            'issued_on': timezone.localdate(),
            'certificate_id': f'SF-ESG-{profile.pk}-{timezone.localdate():%Y%m%d}',
            'food_value_saved_kgs': food_value_saved_kgs,
            'waste_disposal_saved_kgs': waste_disposal_saved_kgs,
            'total_savings_kgs': total_savings_kgs,
            'savings_formula': '380 сом/кг стоимости продуктов + 18 сом/кг экономии на вывозе ТБО',
            'category_breakdown': category_breakdown,
        })


@extend_schema(tags=['POS & Mobile Integration'])
class POSSyncView(APIView):
    authentication_classes = [POSKeyAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(request=POSInputSerializer, responses={201: POSOutputSerializer, 200: POSOutputSerializer})
    @transaction.atomic
    def post(self, request):
        s = POSInputSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        profile = BusinessProfile.objects.select_for_update().get(user=request.user)
        # Recheck under the same lock used for rotation/revocation.
        if profile.pos_key_hash != key_hash(request.headers.get('X-POS-API-Key', '')):
            raise PermissionDenied('Ключ отозван.')
        values = s.validated_data
        digest = hashlib.sha256(json.dumps(values, default=str, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
        previous = POSSync.objects.filter(business=profile, reference=values['reference']).first()
        if previous:
            if previous.payload_hash != digest:
                return Response({'detail': 'Этот reference уже использован с другим содержимым.'}, status=409)
            return Response({'request_ids': previous.request_ids, 'replayed': True})
        if 'sender_liability_accepted' not in values:
            raise serializers.ValidationError({'sender_liability_accepted': LIABILITY_REQUIRED})
        ids = []
        for item in values['items']:
            data = dict(item, sender_liability_accepted=values['sender_liability_accepted'])
            data['title'] = data.pop('name')
            if 'food_kind' not in data:
                text = (data['title']+' '+data['description']).lower()
                data['food_kind'] = ('recycling' if any(w in text for w in ['очистк', 'компост', 'чёрств', 'черств', 'корм', 'остатки тарел'])
                    else 'bakery' if any(w in text for w in ['хлеб', 'выпеч', 'лепёш', 'круассан'])
                    else 'salads' if 'салат' in text else 'hot_meals' if any(w in text for w in ['плов', 'суп', 'горяч']) else 'ingredients')
            data.update(address=profile.address, latitude=profile.latitude, longitude=profile.longitude,
                        pickup_time_window=f'{profile.pickup_time:%H:%M} (Бишкек)')
            ids.append(create_batch(request.user, data).pk)
        POSSync.objects.create(business=profile, reference=values['reference'], payload_hash=digest, request_ids=ids)
        return Response({'request_ids': ids, 'replayed': False}, status=status.HTTP_201_CREATED)


@extend_schema(tags=['Farmer & Recycling'])
class FarmerViewSet(viewsets.GenericViewSet):
    queryset = FoodRequest.objects.none()
    permission_classes = [IsAuthenticated]
    serializer_class = FarmerSerializer
    lookup_value_regex = r'[0-9]+'

    def profile(self):
        require_role(self.request.user, 'farmer')
        profile = FarmerProfile.objects.select_related('point').filter(user=self.request.user).first()
        if not profile:
            with transaction.atomic():
                # Lock user so concurrent first visits cannot create orphan points.
                User.objects.select_for_update().get(pk=self.request.user.pk)
                profile = FarmerProfile.objects.filter(user=self.request.user).first()
                if not profile:
                    point = DropoffPoint.objects.create(name=self.request.user.full_name or 'Моя эко-ферма',
                        type='RECYCLING', address='Бишкек', latitude='42.910150', longitude='74.636700')
                    profile = FarmerProfile.objects.create(user=self.request.user, point=point, fractions=['compost'])
        return profile

    @extend_schema(responses={200: inline_serializer(name='FarmerProfileResponse', fields={
        'point_id': serializers.IntegerField(),
        'name': serializers.CharField(),
        'address': serializers.CharField(),
        'daily_limit_kg': serializers.DecimalField(max_digits=10, decimal_places=2),
        'received_today_kg': serializers.DecimalField(max_digits=10, decimal_places=2),
        'remaining_kg': serializers.DecimalField(max_digits=10, decimal_places=2),
        'fractions': serializers.ListField(child=serializers.CharField()),
        'is_active': serializers.BooleanField(),
    })})
    @action(detail=False, methods=['get', 'patch'], url_path='profile')
    def settings_profile(self, request):
        profile = self.profile()
        if request.method == 'PATCH':
            s = FarmerSerializer(data=request.data)
            s.is_valid(raise_exception=True)
            with transaction.atomic():
                profile = FarmerProfile.objects.select_for_update().get(pk=profile.pk)
                profile.daily_limit_kg, profile.fractions = s.validated_data['daily_limit_kg'], s.validated_data['fractions']
                profile.save(update_fields=['daily_limit_kg', 'fractions'])
                profile.point.is_active = s.validated_data['is_active']
                profile.point.save(update_fields=['is_active'])
        used = FarmerReceipt.objects.filter(farmer=profile, created_at__date=timezone.localdate()).aggregate(n=Sum('weight_kg'))['n'] or 0
        return Response({'point_id': profile.point_id, 'name': profile.point.name, 'address': profile.point.address,
            'daily_limit_kg': profile.daily_limit_kg, 'received_today_kg': used,
            'remaining_kg': max(Decimal(0), profile.daily_limit_kg-used),
            'fractions': profile.fractions, 'is_active': profile.point.is_active})

    @extend_schema(responses={200: FoodRequestSerializer(many=True)})
    @action(detail=False, methods=['get'])
    def incoming(self, request):
        profile = self.profile()
        qs = FoodRequest.objects.filter(final_category='RECYCLING', status__in=['CREATED', 'ACCEPTED', 'PICKED_UP', 'DELIVERED'])
        from django.db.models import Q
        qs = qs.filter(Q(dropoff_point=None, status__in=['CREATED', 'ACCEPTED', 'PICKED_UP']) | Q(dropoff_point=profile.point))
        return Response(FoodRequestSerializer(qs.select_related('donor', 'volunteer', 'dropoff_point').prefetch_related('photos'), many=True, context={'request': request}).data)

    @extend_schema(request=ReceiveSerializer, responses={200: FoodRequestSerializer}, parameters=[OpenApiParameter('id', int, OpenApiParameter.PATH)])
    @action(detail=True, methods=['post'])
    @transaction.atomic
    def receive(self, request, pk=None):
        from django.shortcuts import get_object_or_404
        profile = self.profile()
        food = get_object_or_404(FoodRequest.objects.select_for_update(), pk=pk)
        profile = FarmerProfile.objects.select_for_update().select_related('point').get(pk=profile.pk)
        s = ReceiveSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        fraction = s.validated_data['fraction']
        if food.status != 'PICKED_UP' or food.final_category != 'RECYCLING':
            raise serializers.ValidationError('Нужна забранная партия категории «На переработку».')
        if food.dropoff_point_id and food.dropoff_point_id != profile.point_id:
            raise PermissionDenied('Партия назначена другой точке.')
        if not profile.point.is_active or fraction not in profile.fractions:
            raise serializers.ValidationError('Точка закрыта или не принимает эту фракцию.')
        used = FarmerReceipt.objects.filter(farmer=profile, created_at__date=timezone.localdate()).aggregate(n=Sum('weight_kg'))['n'] or 0
        if used+food.weight_kg > profile.daily_limit_kg:
            raise serializers.ValidationError('Дневной лимит приёма будет превышен.')
        FarmerReceipt.objects.create(farmer=profile, food_request=food, fraction=fraction, weight_kg=food.weight_kg)
        food.dropoff_point, food.status, food.delivered_at = profile.point, 'DELIVERED', timezone.now()
        food.save(update_fields=['dropoff_point', 'status', 'delivered_at', 'updated_at'])
        return Response(FoodRequestSerializer(food, context={'request': request}).data)


@extend_schema(tags=['Volunteer Patronage'])
class VolunteerPatronageView(APIView):
    permission_classes = [IsAuthenticated]
    _response_schema = inline_serializer(name='VolunteerPatronageResponse', fields={
        'businesses': serializers.ListField(child=serializers.DictField()),
        'districts': serializers.ListField(child=serializers.DictField()),
    })

    def _ensure_allowed(self, user):
        if user.role not in ('volunteer', 'admin') and not user.is_superuser:
            raise PermissionDenied('Шефство доступно волонтёрам и администраторам.')

    def _payload(self, user):
        biz_ids = set(
            VolunteerPatronage.objects.filter(user=user, business__isnull=False).values_list('business_id', flat=True)
        )
        districts_sub = set(
            VolunteerPatronage.objects.filter(user=user).exclude(district='').values_list('district', flat=True)
        )
        businesses = [
            {
                'id': b.pk,
                'name': b.name,
                'address': b.address,
                'pickup_time': f'{b.pickup_time:%H:%M}',
                'subscribed': b.pk in biz_ids,
            }
            for b in BusinessProfile.objects.order_by('name')
        ]
        districts = [
            {'name': name, 'subscribed': name in districts_sub}
            for name, _ in BISHKEK_DISTRICTS
        ]
        return {'businesses': businesses, 'districts': districts}

    @extend_schema(responses={200: _response_schema})
    def get(self, request):
        self._ensure_allowed(request.user)
        return Response(self._payload(request.user))

    @extend_schema(request=PatronageToggleSerializer, responses={200: _response_schema})
    @transaction.atomic
    def post(self, request):
        self._ensure_allowed(request.user)
        s = PatronageToggleSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        biz_id = s.validated_data.get('business_id')
        district = s.validated_data.get('district')
        desired = s.validated_data.get('subscribed')

        if biz_id:
            biz = BusinessProfile.objects.filter(pk=biz_id).first()
            if not biz:
                raise serializers.ValidationError({'business_id': 'Заведение не найдено.'})
            existing = VolunteerPatronage.objects.filter(user=request.user, business=biz).first()
            should_subscribe = (not existing) if desired is None else desired
            if should_subscribe and not existing:
                VolunteerPatronage.objects.create(user=request.user, business=biz)
            elif not should_subscribe and existing:
                existing.delete()
        else:
            valid_names = {name for name, _ in BISHKEK_DISTRICTS}
            if district not in valid_names:
                raise serializers.ValidationError({'district': 'Неизвестный район Бишкека.'})
            existing = VolunteerPatronage.objects.filter(user=request.user, district=district).first()
            should_subscribe = (not existing) if desired is None else desired
            if should_subscribe and not existing:
                VolunteerPatronage.objects.create(user=request.user, district=district)
            elif not should_subscribe and existing:
                existing.delete()

        return Response(self._payload(request.user))
