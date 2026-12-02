import hmac
import logging
import time
from decimal import Decimal

import redis
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import F
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.requests.ai_service import analyze_food_with_gemini, calculate_points_reward
from apps.requests.models import FoodRequest, FoodRequestStatus
from .models import DropoffPoint

logger = logging.getLogger(__name__)
User = get_user_model()

BOX_CMD_TTL_SECONDS = 20
FULL_THRESHOLD_PERCENT = 80


def get_box_redis():
    """Return Redis client for smart-box hardware command queue."""
    return redis.Redis.from_url(
        settings.REDIS_URL,
        decode_responses=True,
        socket_connect_timeout=2,
        socket_timeout=2,
    )


def _verify_station_key(request) -> None:
    expected = getattr(settings, 'SMART_BOX_STATION_KEY', '') or ''
    if not expected:
        return
    provided = request.headers.get('X-Station-Key', '')
    if not provided or not hmac.compare_digest(provided, expected):
        raise PermissionDenied('Неверный ключ станции X-Station-Key.')


def _resolve_station(box_id: str) -> DropoffPoint:
    station = DropoffPoint.objects.filter(code=box_id, is_active=True).first()
    if station is None:
        raise NotFound(f'Станция "{box_id}" не найдена или неактивна.')
    return station


def _resolve_smart_box_donor(user):
    if user is not None and getattr(user, 'is_authenticated', False):
        return user, True
    donor = (
        User.objects.filter(email='donor@demo.savefood.test', is_active=True).first()
        or User.objects.filter(role='donor', is_active=True).order_by('id').first()
        or User.objects.filter(is_active=True).order_by('id').first()
    )
    return donor, False


class SmartBoxStationOutputSerializer(serializers.Serializer):
    box_id = serializers.CharField()
    name = serializers.CharField()
    address = serializers.CharField()
    is_active = serializers.BooleanField()
    is_full = serializers.BooleanField()
    fill_percent = serializers.IntegerField()


class SmartBoxScanInputSerializer(serializers.Serializer):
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
    command = serializers.CharField(allow_null=True)
    points_earned = serializers.IntegerField()
    ai_comment = serializers.CharField()


class SmartBoxCommandOutputSerializer(serializers.Serializer):
    box_id = serializers.CharField()
    command = serializers.CharField(allow_null=True)


class SmartBoxTelemetryInputSerializer(serializers.Serializer):
    event = serializers.ChoiceField(choices=['deposited', 'heartbeat', 'opened', 'closed'])
    box_number = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=10)
    fill_percent = serializers.IntegerField(required=False, allow_null=True, min_value=0, max_value=100)


class SmartBoxTelemetryOutputSerializer(serializers.Serializer):
    box_id = serializers.CharField()
    event = serializers.CharField()
    fill_percent = serializers.IntegerField()
    is_full = serializers.BooleanField()
    request_id = serializers.IntegerField(allow_null=True)
    request_status = serializers.CharField(allow_null=True)


@extend_schema(tags=['Smart Boxes (Physical AI)'])
class SmartBoxDetailView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(
        summary='Получение метаданных умного эко-бокса',
        responses={200: SmartBoxStationOutputSerializer},
    )
    def get(self, request, box_id: str):
        station = DropoffPoint.objects.filter(code=box_id).first()
        if station is None:
            raise NotFound(f'Станция "{box_id}" не найдена.')

        return Response(
            {
                'box_id': station.code,
                'name': station.name,
                'address': station.address,
                'is_active': station.is_active,
                'is_full': station.is_full,
                'fill_percent': station.fill_percent,
            },
            status=status.HTTP_200_OK,
        )


@extend_schema(tags=['Smart Boxes (Physical AI)'])
class SmartBoxScanView(APIView):
    permission_classes = [AllowAny]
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
        station = _resolve_station(box_id)
        serializer = SmartBoxScanInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        photo = serializer.validated_data['photo']
        description = (serializer.validated_data.get('description') or '').strip()

        started_at = time.monotonic()
        ai_result = analyze_food_with_gemini(
            description=description or 'Фото продукта у умного эко-бокса',
            image_file=photo,
            weight_kg=1.0,
        )

        raw_category = str(ai_result.get('ai_category') or 'NOT_FOOD').upper()
        is_food = bool(ai_result.get('is_food', False)) and raw_category != 'NOT_FOOD'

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

        if command in ('1', '2'):
            get_box_redis().set(f'box_cmd:{box_id}', command, ex=BOX_CMD_TTL_SECONDS)

        if is_food:
            donor, award_now = _resolve_smart_box_donor(getattr(request, 'user', None))
            if donor is not None:
                try:
                    photo.seek(0)
                except Exception:
                    pass
                with transaction.atomic():
                    FoodRequest.objects.create(
                        donor=donor,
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
                        points_awarded=award_now,
                        contact_phone=getattr(donor, 'phone', '') or '',
                        latitude=station.latitude,
                        longitude=station.longitude,
                        address=station.address,
                    )
                    if award_now and points_earned > 0:
                        User.objects.filter(pk=donor.pk).update(points_balance=F('points_balance') + points_earned)

        latency_ms = int(round((time.monotonic() - started_at) * 1000))
        log_msg = f'[SMART_BOX] station={box_id} category={ai_category} cmd={command} latency={latency_ms}ms'
        print(log_msg, flush=True)
        logger.info(log_msg)

        return Response(
            {
                'box_id': box_id,
                'is_edible': is_edible,
                'ai_category': ai_category,
                'box_number': box_number,
                'box_label': box_label,
                'command': command,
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
        _resolve_station(box_id)

        cmd = get_box_redis().getdel(f'box_cmd:{box_id}')
        if cmd is not None:
            log_msg = f'[SMART_BOX] station={box_id} command_dispatched={cmd}'
            print(log_msg, flush=True)
            logger.info(log_msg)

        return Response({'box_id': box_id, 'command': cmd}, status=status.HTTP_200_OK)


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
            if event == 'deposited':
                latest_request = (
                    FoodRequest.objects
                    .select_for_update()
                    .filter(dropoff_point=station, status=FoodRequestStatus.CREATED)
                    .order_by('-created_at')
                    .first()
                )
                if latest_request is not None:
                    latest_request.status = FoodRequestStatus.READY_FOR_PICKUP
                    latest_request.save(update_fields=['status', 'updated_at'])
                    updated_request = latest_request

            if fill_percent is not None:
                station.fill_percent = fill_percent
                station.is_full = fill_percent >= FULL_THRESHOLD_PERCENT
                station.save(update_fields=['fill_percent', 'is_full', 'updated_at'])

        log_msg = (
            f'[SMART_BOX] station={box_id} telemetry event={event} '
            f'fill={station.fill_percent}% is_full={station.is_full}'
        )
        print(log_msg, flush=True)
        logger.info(log_msg)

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
