import hashlib
import secrets
from decimal import Decimal
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q, Sum
from apps.requests.models import FoodRequest
from apps.requests.ai_service import calculate_points_reward, infer_food_safety
from .models import Badge, UserBadge, NotificationLog, BusinessProfile, VolunteerPatronage

BISHKEK_DISTRICTS = [
    ('Центр / пр. Чуй', ('чуй', 'центр', 'киевск', 'тоглок', 'эркиндик', 'ала-тоо', 'советск', 'абдрахманов')),
    ('Первомайский район', ('первомай', 'манас', 'жибек жолу', 'московск', 'токтогул')),
    ('Октябрьский район', ('октябрь', 'ахунбаев', 'южн', 'микрорайон', 'асанбай', 'орто-сай', 'кок-жар')),
    ('Свердловский район', ('свердлов', 'аламудун', 'аламедин', 'ибраимов', 'восток', 'лебединовк')),
    ('Ленинский район', ('ленин', 'джал', 'ошск', 'ден сяопин', 'гагарин', 'арча-бешик')),
]

B2B_QUICK_BOX_PRESETS = {
    'bakery_box': {
        'title': 'Бокс конца смены: Выпечка и десерты',
        'description': 'Свежая выпечка, хлеб и десерты конца смены. Готово к раздаче.',
        'weight_kg': Decimal('4.00'),
        'food_kind': 'bakery',
        'expiry_info': 'Приготовлено сегодня (конец смены)',
        'storage_conditions': 'Сухая закрытая упаковка, комнатная температура',
    },
    'hot_meals_box': {
        'title': 'Бокс конца смены: Горячие блюда с кухни',
        'description': 'Готовые горячие блюда с раздачи после смены в гастроёмкостях.',
        'weight_kg': Decimal('12.00'),
        'food_kind': 'hot_meals',
        'expiry_info': 'Приготовлено сегодня, рекомендуется забрать в течение 3 часов',
        'storage_conditions': 'Холодильник +2…+6°C или термобокс',
    },
    'farm_prep_box': {
        'title': 'Бокс конца смены: Овощи и заготовки для фермы',
        'description': 'Овощные очистки, обрезки и заготовки для фермеров на корм и компост.',
        'weight_kg': Decimal('15.00'),
        'food_kind': 'recycling',
        'expiry_info': 'Заготовки текущей смены (на переработку)',
        'storage_conditions': 'Отдельные чистые контейнеры для переработки',
    },
}

BADGES = [
    ('first', '🌱', 'Первый шаг', 'Первая созданная или доставленная заявка', 'first_request', 1),
    ('bishkek', '🏙️', 'Спасатель Бишкека', 'Спасено 10 кг еды', 'saved_kg', 10),
    ('hero', '🌍', 'Эко-герой', 'Спасено 50 кг еды', 'saved_kg', 50),
    ('lightning', '⚡', 'Молниеносный волонтёр', 'Завершено 5 доставок', 'deliveries', 5),
    ('zero', '♻️', 'Нулевой отход', 'Партия передана на переработку', 'recycling', 1),
    ('ambassador', '🎟️', 'Амбассадор SaveFood', 'Первый обмен баллов на купон', 'redemptions', 1),
]


def seed_badges():
    for code, icon, name, description, metric, target in BADGES:
        Badge.objects.update_or_create(code=code, defaults=dict(icon=icon, name=name,
            description=description, metric=metric, target=target))


def metrics(user):
    involved = FoodRequest.objects.filter(Q(donor=user) | Q(volunteer=user))
    picked = involved.filter(status__in=['PICKED_UP', 'DELIVERED'])
    return {
        'first_request': int(involved.filter(Q(donor=user) | Q(status='DELIVERED')).exists()),
        'saved_kg': picked.filter(final_category='EDIBLE').aggregate(n=Sum('weight_kg'))['n'] or Decimal(0),
        'deliveries': involved.filter(volunteer=user, status='DELIVERED').count(),
        'recycling': involved.filter(final_category='RECYCLING', status='DELIVERED').count(),
        'redemptions': user.redeemed_rewards.count(),
    }


def award_badges(user):
    values = metrics(user)
    for badge in Badge.objects.all():
        if values.get(badge.metric, 0) >= badge.target:
            UserBadge.objects.get_or_create(user=user, badge=badge)
    return values


def enqueue(log_id):
    # The persisted outbox is retried by beat if Redis is temporarily unavailable.
    from .tasks import send_notification
    try:
        send_notification.apply_async(args=[log_id], retry=False)
    except Exception:
        pass


def notify(user, event, text, food=None):
    if food:
        log, created = NotificationLog.objects.get_or_create(user=user, food_request=food,
            event=event, defaults={'text': text})
    else:
        log, created = NotificationLog.objects.create(user=user, event=event, text=text), True
    if created:
        if not settings.TELEGRAM_BOT_TOKEN or not user.telegram_chat_id:
            log.status = 'logged'
            log.error = 'bot_not_configured' if not settings.TELEGRAM_BOT_TOKEN else 'chat_not_linked'
            log.save(update_fields=['status', 'error'])
        else:
            transaction.on_commit(lambda: enqueue(log.pk))
    return log


def format_request_notification(food, created=False):
    frontend_url = getattr(settings, 'FRONTEND_URL', '').rstrip('/')
    request_url = f'{frontend_url}/#request/{food.pk}' if frontend_url else f'/#request/{food.pk}'
    if not created:
        text = (
            f'Заявка #{food.pk}: {food.get_status_display()} · {food.weight_kg} кг · '
            f'{food.get_final_category_display()} · {food.address}'
        )
        if food.status == 'PICKED_UP':
            text += f' · Начислено {food.points_reward} баллов'
        return f'{text}\nКарточка заявки: {request_url}'

    title = f' ({food.title})' if food.title else ''
    description = (food.description or '').strip()
    if len(description) > 300:
        description = description[:297] + '...'
    pickup_window = (food.pickup_time_window or 'По договорённости').strip()
    phone = (food.contact_phone or getattr(food.donor, 'phone', '') or 'Не указан').strip()
    twogis_url = f'https://2gis.kg/bishkek/geo/{food.longitude},{food.latitude}'
    osm_url = (
        f'https://www.openstreetmap.org/?mlat={food.latitude}&mlon={food.longitude}'
        f'#map=16/{food.latitude}/{food.longitude}'
    )
    return (
        f'Новая заявка #{food.pk}{title}\n'
        f'Категория: {food.get_final_category_display()}\n'
        f'Вес: {food.weight_kg} кг\n'
        f'Описание: {description}\n'
        f'Адрес: {food.address}\n'
        f'Окно забора: {pickup_window}\n'
        f'Телефон отправителя: {phone}\n'
        f'Открыть заявку: {request_url}\n'
        f'Карта (2GIS): {twogis_url}\n'
        f'Карта (OSM): {osm_url}'
    )


def patron_user_ids_for_food(food):
    patron_ids = set()
    biz = BusinessProfile.objects.filter(user_id=food.donor_id).first()
    if biz:
        patron_ids.update(
            VolunteerPatronage.objects.filter(business=biz).values_list('user_id', flat=True)
        )
    addr = (food.address or '').lower()
    if addr:
        matched_districts = [
            name for name, keywords in BISHKEK_DISTRICTS
            if name.lower() in addr or any(kw in addr for kw in keywords)
        ]
        if matched_districts:
            patron_ids.update(
                VolunteerPatronage.objects.filter(district__in=matched_districts).values_list('user_id', flat=True)
            )
    return patron_ids


def food_changed(food, created):
    award_badges(food.donor)
    if food.volunteer_id:
        award_badges(food.volunteer)
    text = format_request_notification(food, created=created)
    if created:
        volunteers = list(get_user_model().objects.filter(role='volunteer', is_active=True, is_verified=True))
        priority_ids = patron_user_ids_for_food(food)
        volunteers.sort(key=lambda u: (0 if u.pk in priority_ids else 1, u.pk))
        for user in volunteers:
            msg = f'⭐ ПРИОРИТЕТ (Ваше шефство)\n{text}' if user.pk in priority_ids else text
            notify(user, 'CREATED', msg, food)
    elif food.status in ['ACCEPTED', 'PICKED_UP', 'DELIVERED']:
        notify(food.donor, food.status, text, food)


def key_hash(key):
    return hashlib.sha256(key.encode()).hexdigest()


def new_pos_key(profile):
    key = 'sf_pos_' + secrets.token_urlsafe(32)
    profile.pos_key_hash = key_hash(key)
    profile.pos_key_hint = key[:10] + '…' + key[-4:]
    profile.save(update_fields=['pos_key_hash', 'pos_key_hint'])
    return key


def create_batch(user, data):
    kind = data.pop('food_kind', 'ingredients')
    category = 'RECYCLING' if kind == 'recycling' else 'EDIBLE'
    data.setdefault('contact_phone', user.phone or '')
    safety = infer_food_safety(
        category,
        kind,
        f"{data.get('title', '')} {data.get('description', '')} {data.get('storage_conditions', '')}",
        float(data['weight_kg']),
    )
    return FoodRequest.objects.create(
        donor=user,
        **data,
        food_type=kind,
        ai_category=category,
        final_category=category,
        ai_comment='Предварительная категория по данным заведения/POS. Нужен осмотр волонтёра.',
        storage_requirement=safety['storage_requirement'],
        safe_window_hours=safety['safe_window_hours'],
        estimated_portions=safety['estimated_portions'],
        points_reward=calculate_points_reward(category, float(data['weight_kg'])),
    )
