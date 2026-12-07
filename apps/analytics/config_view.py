from django.conf import settings
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.dropoff_points.models import FacilityKind
from apps.impact.serializers import FRACTIONS, KINDS
from apps.impact.services import B2B_QUICK_BOX_PRESETS
from apps.requests.models import (
    FoodRequestStatus,
    REQUEST_CATEGORY_CHOICES,
    StorageRequirement,
)
from apps.requests.views import GPS_VERIFIED_RADIUS_M

ROLE_METADATA = (
    ('donor', 'Отправитель', 'gift'),
    ('volunteer', 'Волонтёр', 'route'),
    ('manager', 'Менеджер', 'users'),
    ('admin', 'Администратор', 'shield-check'),
    ('business', 'B2B · Рестораны и Тойканы', 'wheat'),
    ('farmer', 'Фермер / Переработчик', 'wheat'),
)

FOOD_KIND_LABELS = {
    'hot_meals': 'Горячие блюда',
    'bakery': 'Выпечка',
    'salads': 'Салаты',
    'ingredients': 'Ингредиенты',
    'recycling': 'На переработку',
}

FRACTION_LABELS = {
    'cattle_feed': 'Корм КРС',
    'poultry_feed': 'Корм птице',
    'compost': 'Компост',
    'biogas': 'Биогаз',
}

QUICK_BOX_UI_META = {
    'bakery_box': {
        'label': 'Выпечка и десерты (4 кг)',
        'badge': 'Съедобно · 4 кг',
        'subtitle': 'Сразу на карту для волонтёров',
        'tone': 'green',
        'icon': 'leaf',
        'test_id': 'quick-box-bakery',
    },
    'hot_meals_box': {
        'label': 'Горячие блюда с кухни (12 кг)',
        'badge': 'Съедобно · 12 кг',
        'subtitle': 'Окно безопасности до 3 ч',
        'tone': 'blue',
        'icon': 'package',
        'test_id': 'quick-box-hot',
    },
    'farm_prep_box': {
        'label': 'Овощи и заготовки для фермы (15 кг)',
        'badge': 'Фермерам · 15 кг',
        'subtitle': 'Компост и корм животным',
        'tone': 'amber',
        'icon': 'recycle',
        'test_id': 'quick-box-farm',
    },
}

DONOR_SAMPLE_PRESETS = (
    {
        'key': 'plov',
        'label': 'Свежий плов и самса',
        'description': 'Свежий плов, приготовлен сегодня',
        'image_url': '/assets/plov.jpg',
        'weight_kg': '3',
        'expiry_info': 'Сегодня; осмотр при заборе',
        'storage_conditions': 'Требует подтверждения отправителем',
        'address': 'Бишкек, проспект Чуй (демо)',
        'pickup_time_window': 'По договорённости',
    },
    {
        'key': 'bread',
        'label': 'Выпечка из пекарни',
        'description': 'Свежий хлеб и выпечка',
        'image_url': '/assets/bread.jpg',
        'weight_kg': '3',
        'expiry_info': 'Сегодня; осмотр при заборе',
        'storage_conditions': 'Требует подтверждения отправителем',
        'address': 'Бишкек, проспект Чуй (демо)',
        'pickup_time_window': 'По договорённости',
    },
    {
        'key': 'scraps',
        'label': 'Овощные очистки для фермы',
        'description': 'Овощные очистки, только для компоста и корма',
        'image_url': '/assets/scraps.jpg',
        'weight_kg': '3',
        'expiry_info': 'Сегодня; осмотр при заборе',
        'storage_conditions': 'Требует подтверждения отправителем',
        'address': 'Бишкек, проспект Чуй (демо)',
        'pickup_time_window': 'По договорённости',
    },
)

STATUS_SHORT_LABELS = {
    FoodRequestStatus.CREATED: 'Ожидает курьера',
    FoodRequestStatus.READY_FOR_PICKUP: 'Готова',
    FoodRequestStatus.ACCEPTED: 'Принята',
    FoodRequestStatus.PICKED_UP: 'Забрана',
    FoodRequestStatus.DELIVERED: 'Доставлена',
    FoodRequestStatus.CANCELLED: 'Отменена',
}

CATEGORY_SHORT_LABELS = {
    'EDIBLE': 'Съедобно',
    'RECYCLING': 'На переработку',
    'NOT_FOOD': 'Не еда',
}

STORAGE_SHORT_LABELS = {
    StorageRequirement.ROOM_TEMP: 'Комнатная температура',
    StorageRequirement.FRIDGE: 'Холодильник +2…+6°C',
    StorageRequirement.FREEZER: 'Заморозка',
}


@extend_schema(tags=['Config'])
class AppConfigView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(responses={200: inline_serializer(name='AppConfigResponse', fields={
        'app_name': serializers.CharField(),
        'city': serializers.CharField(),
        'city_prepositional': serializers.CharField(),
        'frontend_url': serializers.CharField(),
        'telegram_bot_username': serializers.CharField(),
        'demo_enabled': serializers.BooleanField(),
        'qa_mode': serializers.BooleanField(),
        'apk_download_url': serializers.CharField(),
        'map_default_center': serializers.DictField(),
        'gps_verified_radius_m': serializers.IntegerField(),
        'impact_rates': serializers.DictField(),
        'demo_roles': serializers.ListField(child=serializers.DictField()),
        'dictionaries': serializers.DictField(),
    })})
    def get(self, request):
        demo_enabled = bool(getattr(settings, 'DEMO_ENABLED', False))
        quick_boxes = []
        for key, preset in B2B_QUICK_BOX_PRESETS.items():
            meta = QUICK_BOX_UI_META.get(key, {})
            quick_boxes.append({
                'key': key,
                'title': preset['title'],
                'weight_kg': float(preset['weight_kg']),
                'food_kind': preset['food_kind'],
                'category': 'RECYCLING' if preset['food_kind'] == 'recycling' else 'EDIBLE',
                'label': meta.get('label', preset['title']),
                'badge': meta.get('badge', f"{preset['weight_kg']} кг"),
                'subtitle': meta.get('subtitle', ''),
                'tone': meta.get('tone', 'green'),
                'icon': meta.get('icon', 'package'),
                'test_id': meta.get('test_id', f'quick-box-{key}'),
            })

        return Response({
            'app_name': 'SaveFood',
            'city': 'Бишкек',
            'city_prepositional': 'Бишкеке',
            'frontend_url': getattr(settings, 'FRONTEND_URL', '').rstrip('/'),
            'telegram_bot_username': getattr(settings, 'TELEGRAM_BOT_USERNAME', '') or '',
            'demo_enabled': demo_enabled,
            'qa_mode': settings.QA_MODE,
            'apk_download_url': '/downloads/SaveFood.apk',
            'map_default_center': {
                'lat': 42.8746,
                'lng': 74.5698,
                'zoom': 13,
            },
            'gps_verified_radius_m': GPS_VERIFIED_RADIUS_M,
            'impact_rates': {
                'co2_per_kg': 2.5,
                'portion_weight_kg': 0.4,
                'story_portion_weight_kg': 0.375,
                'points_per_kg_estimate': 10,
                'food_value_kgs_per_kg': 380,
                'waste_disposal_kgs_per_kg': 18,
                'weeks_per_year': 52,
                'avg_speed_kmh': 15,
            },
            'demo_roles': [
                {'role': role, 'label': label, 'icon': icon_name}
                for role, label, icon_name in ROLE_METADATA
            ] if demo_enabled else [],
            'dictionaries': {
                'roles': {role: label for role, label, _ in ROLE_METADATA},
                'statuses': {k: STATUS_SHORT_LABELS.get(k, v) for k, v in FoodRequestStatus.choices},
                'status_steps': [
                    FoodRequestStatus.CREATED,
                    FoodRequestStatus.ACCEPTED,
                    FoodRequestStatus.PICKED_UP,
                    FoodRequestStatus.DELIVERED,
                ],
                'categories': {k: CATEGORY_SHORT_LABELS.get(k, v) for k, v in REQUEST_CATEGORY_CHOICES},
                'storage_requirements': {k: STORAGE_SHORT_LABELS.get(k, v) for k, v in StorageRequirement.choices},
                'facility_kinds': dict(FacilityKind.choices),
                'food_kinds': [{'key': k, 'label': FOOD_KIND_LABELS.get(k, k)} for k in KINDS],
                'fractions': {k: FRACTION_LABELS.get(k, k) for k in FRACTIONS},
                'quick_box_presets': quick_boxes,
                'donor_sample_presets': list(DONOR_SAMPLE_PRESETS) if demo_enabled else [],
            },
        })
