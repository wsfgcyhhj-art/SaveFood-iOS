import hmac
import logging
import time
from datetime import timedelta
from decimal import Decimal

import redis
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.base.fields import SenderLiabilityMixin
from apps.impact.services import notify
from apps.requests.ai_service import analyze_food_with_gemini, calculate_points_reward
from apps.requests.models import FoodRequest, FoodRequestStatus
from .models import DropoffPoint

logger = logging.getLogger(__name__)
User = get_user_model()

BOX_CMD_TTL_SECONDS = 30
SCAN_MAX_DISPATCH_SECONDS = 16.0

CONTROL_ACTION_COMMANDS = {
    'open_both': 'O',
    'close_both': 'C',
    'open_1': 'A',
    'close_1': 'a',
    'open_2': 'B',
    'close_2': 'b',
    'close_and_reset': 'C',
}


def get_box_redis():
    return redis.Redis.from_url(
        settings.REDIS_URL,
        decode_responses=True,
        socket_connect_timeout=2,
        socket_timeout=2,
    )


def enqueue_box_command(box_id: str, command: str) -> None:
    r = get_box_redis()
    key = f'box_cmd_queue:{box_id}'
    r.rpush(key, command)
    r.expire(key, BOX_CMD_TTL_SECONDS)


def dequeue_box_command(box_id: str) -> str | None:
    r = get_box_redis()
    cmd = r.lpop(f'box_cmd_queue:{box_id}')
    if cmd is None:
        # Stations may still have a pending command under the old Redis key.
        cmd = r.getdel(f'box_cmd:{box_id}')
    return cmd


def _ensure_volunteer_control_access(user) -> None:
    if user is None or not getattr(user, 'is_authenticated', False):
        raise PermissionDenied('Требуется авторизация.')
    if getattr(user, 'is_staff', False) or getattr(user, 'is_superuser', False):
        return
    role = getattr(user, 'role', '')
    if role in ('manager', 'admin'):
        return
    if role == 'volunteer' and bool(getattr(user, 'is_verified', False)):
        return
    raise PermissionDenied(
        'Управление умным эко-боксом доступно только верифицированным волонтёрам, менеджерам и администраторам.'
    )


def _verify_station_key(request) -> None:
    expected = getattr(settings, 'SMART_BOX_STATION_KEY', '') or ''
    if not expected:
        raise PermissionDenied('Служебный доступ станции отключён.')
    provided = request.headers.get('X-Station-Key', '')
    if not provided or not hmac.compare_digest(provided, expected):
        raise PermissionDenied('Неверный ключ станции X-Station-Key.')


def _resolve_station(box_id: str) -> DropoffPoint:
    station = DropoffPoint.objects.filter(code=box_id, type='smart_box', is_active=True).first()
    if station is None:
        raise NotFound(f'Станция "{box_id}" не найдена или неактивна.')
    return station


def _station_online(box_id):
    return bool(settings.SMART_BOX_STATION_KEY and (
        settings.QA_MODE or cache.get(f'box-telemetry:{box_id}')
    ))


def _station_offline_response():
    return Response({'detail': 'Станция не передаёт показания датчика.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)


def _station_is_full(station):
    return station.is_full or station.fill_percent >= settings.SMART_BOX_FULL_THRESHOLD_PERCENT


def _station_full_response():
    return Response(
        {'detail': 'Станция заполнена. Приём временно приостановлен до вывоза волонтёром.'},
        status=status.HTTP_409_CONFLICT,
    )


class SmartBoxStationOutputSerializer(serializers.Serializer):
    box_id = serializers.CharField()
    name = serializers.CharField()
    address = serializers.CharField()
    is_active = serializers.BooleanField()
    is_full = serializers.BooleanField()
    fill_percent = serializers.IntegerField()
    pending_pickups_count = serializers.IntegerField()
    is_online = serializers.BooleanField()


class SmartBoxScanInputSerializer(SenderLiabilityMixin, serializers.Serializer):
    sender_liability_accepted = serializers.BooleanField(required=False)
    photo = serializers.ImageField(required=True, help_text='Фотография продукта с камеры телефона')
    description = serializers.CharField(
        required=False,
        allow_blank=True,
        default='',
        help_text='Опциональный комментарий пользователя о продукте',
    )


class SmartBoxScanOutputSerializer(serializers.Serializer):
    box_id = serializers.CharField()
    is_edible = serializers.BooleanField()
    ai_category = serializers.ChoiceField(choices=['edible', 'recycle', 'not_food'])
    box_number = serializers.IntegerField(allow_null=True)
    box_label = serializers.CharField(allow_null=True)
    request_id = serializers.IntegerField(allow_null=True)
    command = serializers.CharField(allow_null=True)
    points_earned = serializers.IntegerField()
    ai_comment = serializers.CharField()


class SmartBoxCommandOutputSerializer(serializers.Serializer):
    box_id = serializers.CharField()
    request_id = serializers.IntegerField(allow_null=True)
    command = serializers.CharField(allow_null=True)
    reset_confirmation_required = serializers.BooleanField(required=False)


class SmartBoxTelemetryInputSerializer(serializers.Serializer):
    event = serializers.ChoiceField(choices=['deposited', 'heartbeat', 'opened', 'closed', 'reset'])
    request_id = serializers.IntegerField(required=False, min_value=1)
    box_number = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=10)
    fill_percent = serializers.IntegerField(required=False, allow_null=True, min_value=0, max_value=100)


class SmartBoxTelemetryOutputSerializer(serializers.Serializer):
    box_id = serializers.CharField()
    event = serializers.CharField()
    fill_percent = serializers.IntegerField()
    is_full = serializers.BooleanField()
    request_id = serializers.IntegerField(allow_null=True)
    request_status = serializers.CharField(allow_null=True)


class SmartBoxControlInputSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=list(CONTROL_ACTION_COMMANDS.keys()))


class SmartBoxControlOutputSerializer(serializers.Serializer):
    box_id = serializers.CharField()
    action = serializers.CharField()
    command = serializers.CharField()
    picked_up_count = serializers.IntegerField()
    station_is_full = serializers.BooleanField()
    fill_percent = serializers.IntegerField()
    awaiting_confirmation = serializers.BooleanField(required=False)


def _complete_pickup_reset(station, volunteer):
    station.is_full = False
    station.fill_percent = 0
    station.save(update_fields=['is_full', 'fill_percent', 'updated_at'])
    now = timezone.now()
    ready = list(FoodRequest.objects.select_for_update().filter(
        dropoff_point=station, status=FoodRequestStatus.READY_FOR_PICKUP,
    ))
    for food in ready:
        food.status = FoodRequestStatus.PICKED_UP
        food.volunteer = volunteer
        food.picked_up_at = now
        if not food.points_awarded and food.donor_id:
            User.objects.filter(pk=food.donor_id).update(points_balance=F('points_balance') + food.points_reward)
            food.points_awarded = True
        food.save(update_fields=['status', 'volunteer', 'picked_up_at', 'points_awarded', 'updated_at'])
    return len(ready)


@extend_schema(tags=['Smart Boxes (Physical AI)'])
class SmartBoxDetailView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(
        summary='Получение метаданных умного эко-бокса',
        responses={200: SmartBoxStationOutputSerializer},
    )
    def get(self, request, box_id: str):
        station = DropoffPoint.objects.filter(code=box_id, type='smart_box').first()
        if station is None:
            raise NotFound(f'Станция "{box_id}" не найдена.')

        pending_pickups_count = FoodRequest.objects.filter(
            dropoff_point=station,
            status=FoodRequestStatus.READY_FOR_PICKUP,
        ).count()

        return Response(
            {
                'box_id': station.code,
                'name': station.name,
                'address': station.address,
                'is_active': station.is_active,
                'is_full': _station_is_full(station),
                'is_online': _station_online(box_id),
                'fill_percent': station.fill_percent,
                'pending_pickups_count': pending_pickups_count,
            },
            status=status.HTTP_200_OK,
        )


@extend_schema(tags=['Smart Boxes (Physical AI)'])
class SmartBoxScanView(APIView):
    def get_permissions(self):
        return [AllowAny()] if settings.QA_MODE else [IsAuthenticated()]
    parser_classes = [MultiPartParser, FormParser]
    # Каждый запрос = платный вызов Gemini + команда открытия отсека,
    # поэтому эндпоинт ограничен по частоте.
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'box_scan'

    @extend_schema(
        summary='Сканирование продукта у умного эко-бокса',
        request=SmartBoxScanInputSerializer,
        responses={200: SmartBoxScanOutputSerializer},
    )
    def post(self, request, box_id: str):
        started_at = time.monotonic()
        station = _resolve_station(box_id)
        if not _station_online(box_id):
            return _station_offline_response()
        if _station_is_full(station):
            return _station_full_response()
        serializer = SmartBoxScanInputSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)

        photo = serializer.validated_data['photo']
        description = (serializer.validated_data.get('description') or '').strip()

        ai_result = analyze_food_with_gemini(
            description=description or 'Фото продукта у умного эко-бокса',
            image_file=photo,
            weight_kg=1.0,
        )

        raw_category = str(ai_result.get('ai_category') or 'NOT_FOOD').upper()
        is_food = ai_result.get('is_food') is True and raw_category in ('EDIBLE', 'RECYCLING')
        if is_food and ai_result.get('source') == 'fallback':
            return Response(
                {'detail': 'Визуальный анализ недоступен. Отсеки закрыты. Повторите сканирование.'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        if not is_food:
            is_edible = False
            ai_category = 'not_food'
            command = None
            box_number = None
            box_label = None
            points_earned = 0
        elif raw_category == 'RECYCLING':
            is_edible = False
            ai_category = 'recycle'
            command = '2'
            box_number = 2
            box_label = 'Бокс №2 — На переработку'
            points_earned = int(ai_result.get('points_reward') or calculate_points_reward('RECYCLING', 1.0))
        else:
            raw_category = 'EDIBLE'
            is_edible = True
            ai_category = 'edible'
            command = '1'
            box_number = 1
            box_label = 'Бокс №1 — Для людей'
            points_earned = int(ai_result.get('points_reward') or calculate_points_reward('EDIBLE', 1.0))

        def late_scan_response():
            elapsed_s = time.monotonic() - started_at
            if elapsed_s < SCAN_MAX_DISPATCH_SECONDS:
                return None
            logger.warning(
                '[SMART_BOX] station=%s category=%s cmd=SKIPPED_TIMEOUT latency=%dms',
                box_id, ai_category, round(elapsed_s * 1000),
            )
            return Response(
                {'detail': 'Превышено время анализа фото. Повторите сканирование.'},
                status=status.HTTP_504_GATEWAY_TIMEOUT,
            )

        if (late := late_scan_response()) is not None:
            return late

        food_request = None
        if is_food:
            with transaction.atomic():
                station = DropoffPoint.objects.select_for_update().get(pk=station.pk)
                if _station_is_full(station):
                    return _station_full_response()
                if (late := late_scan_response()) is not None:
                    return late
                if not settings.QA_MODE:
                    cutoff = timezone.now() - timedelta(seconds=settings.SMART_BOX_DEPOSIT_WINDOW)
                    pending = FoodRequest.objects.filter(dropoff_point=station, status=FoodRequestStatus.CREATED)
                    pending.filter(created_at__lt=cutoff).update(status=FoodRequestStatus.CANCELLED)
                    if pending.exists():
                        return Response({'detail': 'Дождитесь завершения предыдущего приёма.'}, status=409)
                donor = request.user if request.user.is_authenticated else None
                photo.seek(0)
                food_request = FoodRequest.objects.create(
                    donor=donor,
                    sender_liability_accepted=serializer.validated_data['sender_liability_accepted'],
                    sender_liability_accepted_at=timezone.now(),
                    sender_liability_version=settings.LIABILITY_VERSION,
                    dropoff_point=station,
                    photo=photo,
                    title=f'Эко-бокс {station.code}: {ai_result.get("food_type") or "Продукт"}'[:255],
                    description=description or ai_result.get('ai_comment') or 'Сдано через умный эко-бокс',
                    weight_kg=Decimal('1.00'),
                    food_type=str(ai_result.get('food_type') or '')[:100],
                    ai_category=raw_category,
                    final_category=raw_category,
                    ai_comment=str(ai_result.get('ai_comment') or ''),
                    storage_requirement=str(ai_result.get('storage_requirement') or 'ROOM_TEMP'),
                    safe_window_hours=int(ai_result.get('safe_window_hours') or 6),
                    estimated_portions=int(ai_result.get('estimated_portions') or 0),
                    points_reward=points_earned,
                    contact_phone=getattr(donor, 'phone', '') or '',
                    latitude=station.latitude,
                    longitude=station.longitude,
                    address=station.address,
                )
                if (late := late_scan_response()) is not None:
                    food_request.photo.delete(save=False)
                    transaction.set_rollback(True)
                    return late
                queued_command = command if settings.QA_MODE else f'{command}:{food_request.pk}'
                enqueue_box_command(box_id, queued_command)

        latency_ms = int(round((time.monotonic() - started_at) * 1000))
        logger.info(
            '[SMART_BOX] station=%s category=%s cmd=%s latency=%dms',
            box_id, ai_category, command, latency_ms,
        )

        return Response(
            {
                'box_id': box_id,
                'is_edible': is_edible,
                'ai_category': ai_category,
                'box_number': box_number,
                'box_label': box_label,
                'command': command,
                'request_id': food_request.pk if food_request else None,
                'points_earned': points_earned,
                'ai_comment': str(ai_result.get('ai_comment') or ''),
            },
            status=status.HTTP_200_OK,
        )


@extend_schema(tags=['Smart Boxes (Physical AI)'])
class SmartBoxCommandView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(
        summary='Получение и атомарное снятие команды для контроллера бокса (Polling)',
        responses={200: SmartBoxCommandOutputSerializer},
    )
    def get(self, request, box_id: str):
        _verify_station_key(request)
        station = _resolve_station(box_id)
        with transaction.atomic():
            station = DropoffPoint.objects.select_for_update().get(pk=station.pk)
            queued = dequeue_box_command(box_id)
            while queued and _station_is_full(station) and queued.split(':', 1)[0] in ('1', '2'):
                queued = dequeue_box_command(box_id)
        cmd, _, reference = (queued or '').partition(':')
        reset_required = reference == 'reset'
        request_id = reference if reference.isdecimal() else ''
        if reset_required and not cache.get(f'box-reset:{box_id}'):
            cmd = ''
            reset_required = False
        if request_id and not FoodRequest.objects.filter(
            pk=request_id, dropoff_point=station, status=FoodRequestStatus.CREATED,
        ).exists():
            cmd, request_id = '', ''
        if cmd:
            logger.info('[SMART_BOX] station=%s command_dispatched=%s', box_id, cmd)

        return Response({
            'box_id': box_id, 'command': cmd or None, 'request_id': int(request_id) if request_id else None,
            **({'reset_confirmation_required': True} if reset_required else {}),
        })



@extend_schema(tags=['Smart Boxes (Physical AI)'])
class SmartBoxTelemetryView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    parser_classes = [JSONParser]

    @extend_schema(
        summary='Приём телеметрии от датчиков умного эко-бокса',
        request=SmartBoxTelemetryInputSerializer,
        responses={200: SmartBoxTelemetryOutputSerializer},
    )
    def post(self, request, box_id: str):
        _verify_station_key(request)
        station = _resolve_station(box_id)

        serializer = SmartBoxTelemetryInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        event = serializer.validated_data['event']
        fill_percent = serializer.validated_data.get('fill_percent')
        updated_request = None

        with transaction.atomic():
            station = DropoffPoint.objects.select_for_update().get(pk=station.pk)
            if event == 'reset' and not settings.QA_MODE:
                key = f'box-reset:{box_id}'
                operator_id = cache.get(key)
                operator = User.objects.filter(pk=operator_id, is_active=True).first()
                if operator:
                    _ensure_volunteer_control_access(operator)
                    _complete_pickup_reset(station, operator)
                    transaction.on_commit(lambda: cache.delete(key))
            if event in ('opened', 'deposited'):
                pending = FoodRequest.objects.select_for_update().filter(
                    dropoff_point=station, status=FoodRequestStatus.CREATED,
                )
                request_id = serializer.validated_data.get('request_id')
                if request_id:
                    cutoff = timezone.now() - timedelta(seconds=settings.SMART_BOX_DEPOSIT_WINDOW)
                    updated_request = pending.filter(pk=request_id, created_at__gte=cutoff).first()
                elif settings.QA_MODE and event == 'deposited':
                    updated_request = pending.order_by('-created_at').first()
                if updated_request and event == 'opened':
                    updated_request.box_opened_at = timezone.now()
                    updated_request.save(update_fields=['box_opened_at', 'updated_at'])
                if updated_request and event == 'deposited':
                    if updated_request.box_opened_at or settings.QA_MODE:
                        updated_request.status = FoodRequestStatus.READY_FOR_PICKUP
                        updated_request.save(update_fields=['status', 'updated_at'])
                    else:
                        updated_request = None

            if fill_percent is not None:
                station.fill_percent = fill_percent
                became_full = not station.is_full and fill_percent >= settings.SMART_BOX_FULL_THRESHOLD_PERCENT
                station.is_full = station.is_full or became_full
                station.save(update_fields=['fill_percent', 'is_full', 'updated_at'])
                if became_full:
                    volunteers = User.objects.filter(
                        role='volunteer', is_active=True, is_verified=True,
                        telegram_chat_id__isnull=False,
                    ).exclude(telegram_chat_id='')
                    for volunteer in volunteers:
                        notify(
                            volunteer, 'SMART_BOX_FULL',
                            f'{station.name} ({station.code}) заполнена на {fill_percent}%. '
                            f'Нужен вывоз. Адрес: {station.address}',
                        )

        if event == 'heartbeat' and fill_percent is not None and not settings.QA_MODE:
            cache.set(f'box-telemetry:{box_id}', True, timeout=settings.SMART_BOX_TELEMETRY_TTL)

        logger.info(
            '[SMART_BOX] station=%s telemetry event=%s fill=%s%% is_full=%s',
            box_id, event, station.fill_percent, station.is_full,
        )

        return Response(
            {
                'box_id': box_id,
                'event': event,
                'fill_percent': station.fill_percent,
                'is_full': station.is_full,
                'request_id': updated_request.pk if updated_request else None,
                'request_status': updated_request.status if updated_request else None,
            },
            status=status.HTTP_200_OK,
        )


@extend_schema(tags=['Smart Boxes (Physical AI)'])
class SmartBoxControlView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [JSONParser]

    @extend_schema(
        summary='Пульт управления умным эко-боксом для волонтёра',
        request=SmartBoxControlInputSerializer,
        responses={200: SmartBoxControlOutputSerializer},
    )
    def post(self, request, box_id: str):
        _ensure_volunteer_control_access(request.user)
        station = _resolve_station(box_id)
        if not _station_online(box_id):
            return _station_offline_response()

        serializer = SmartBoxControlInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action = serializer.validated_data['action']
        cmd = CONTROL_ACTION_COMMANDS[action]
        picked_up_count = 0

        awaiting_confirmation = action == 'close_and_reset' and not settings.QA_MODE
        if awaiting_confirmation:
            key = f'box-reset:{box_id}'
            if not cache.add(key, request.user.pk, timeout=BOX_CMD_TTL_SECONDS):
                return Response({'detail': 'Станция ещё не подтвердила предыдущую команду.'}, status=409)
            enqueue_box_command(box_id, f'{cmd}:reset')
        elif action == 'close_and_reset':
            with transaction.atomic():
                station = DropoffPoint.objects.select_for_update().get(pk=station.pk)
                picked_up_count = _complete_pickup_reset(station, request.user)
                enqueue_box_command(box_id, cmd)
        else:
            enqueue_box_command(box_id, cmd)

        logger.info(
            '[SMART_BOX] station=%s volunteer_control=%s cmd=%s picked_up=%d user=%s',
            box_id, action, cmd, picked_up_count, request.user.pk,
        )

        return Response(
            {
                'box_id': box_id,
                'action': action,
                'command': cmd,
                'picked_up_count': picked_up_count,
                **({'awaiting_confirmation': True} if awaiting_confirmation else {}),
                'station_is_full': station.is_full,
                'fill_percent': station.fill_percent,
            },
            status=status.HTTP_200_OK,
        )
