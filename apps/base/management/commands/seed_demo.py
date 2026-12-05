from hashlib import sha256
from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.dropoff_points.models import DropoffPoint, DropoffPointType, FacilityKind
from apps.organizations.models import Organization
from apps.requests.ai_service import calculate_points_reward
from apps.requests.models import FoodRequest
from apps.rewards.models import Reward


# Реальные городские ориентиры для учебных сценариев.
PHILHARMONIC = ('Бишкек, проспект Чуй, 251', '42.878312', '74.587580')
ALA_TOO = ('Бишкек, проспект Чуй, площадь Ала-Тоо', '42.876304', '74.603882')
FRUNZE = ('Бишкек, улица Фрунзе, 364', '42.880547', '74.605444')
VICTORY = ('Бишкек, площадь Победы', '42.879384', '74.616212')
OSH_BAZAAR = ('Бишкек, улица Бейшеналиевой, Ошский рынок', '42.875000', '74.570000')
RAILWAY = ('Бишкек, бульвар Эркиндик, вокзал Бишкек-2', '42.863979', '74.605708')
ALAMEDIN = ('Бишкек, улица Курманжан Датки, Аламединский рынок', '42.886900', '74.637830')


def update_demo_point(code, legacy_name, name, kind, facility, location, hours):
    address, lat, lng = location
    defaults = {
        'name': name, 'type': kind, 'facility_kind': facility,
        'address': address, 'latitude': lat, 'longitude': lng, 'working_hours': hours,
    }
    if not DropoffPoint.objects.filter(code=code).exists():
        # Привязываем старую запись, чтобы сохранить ссылки заявок и профиля фермера.
        legacy_id = DropoffPoint.objects.filter(
            code__isnull=True, name=legacy_name,
        ).values_list('pk', flat=True).first()
        if legacy_id is not None:
            DropoffPoint.objects.filter(pk=legacy_id).update(code=code)
    point, created = DropoffPoint.objects.get_or_create(code=code, defaults=defaults)
    if not created:
        DropoffPoint.objects.filter(pk=point.pk).exclude(**defaults).update(**defaults)
    return point


def demo_photo_names():
    storage = FoodRequest._meta.get_field('photo').storage
    assets = Path(settings.BASE_DIR) / 'frontend/assets'
    names = {}
    for filename in ('plov.jpg', 'demo-flatbread.jpg', 'demo-produce.jpg', 'demo-lagman.jpg'):
        asset = assets / filename
        if not asset.is_file():
            raise CommandError(f'Не найдено фото для демо-витрины: {filename}')
        data = asset.read_bytes()
        version = sha256(data).hexdigest()[:12]
        name = f'requests/photos/demo/{asset.stem}-{version}.jpg'
        names[filename] = name if storage.exists(name) else storage.save(name, ContentFile(data))
    return names


def update_demo_request(donor, title, location, photo_name, **defaults):
    address, lat, lng = location
    # Статус, история доставки и начисления задаются только при первом создании.
    presentation = {'address': address, 'latitude': lat, 'longitude': lng, 'photo': photo_name}
    defaults.update(sender_liability_accepted=True, sender_liability_accepted_at=timezone.now())
    food, created = FoodRequest.objects.get_or_create(
        donor=donor, title=title, defaults={**defaults, **presentation},
    )
    if not created:
        FoodRequest.objects.filter(pk=food.pk).exclude(**presentation).update(**presentation)
    return food


class Command(BaseCommand):
    help = 'Создать demo-данные без сброса существующих балансов и статусов.'

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEMO_ENABLED:
            raise CommandError('Для тестовой среды установите DEMO_ENABLED=True.')
        User = get_user_model()
        org, _ = Organization.objects.select_for_update().get_or_create(
            name='Эко-движение «Чистый Бишкек» (демо)',
            defaults={'contact_phone': '', 'description': 'Демонстрационная организация.'},
        )
        demo_phones = {
            'donor': '+996 555 000 101',
            'volunteer': '+996 555 000 102',
            'business': '+996 555 000 201',
        }
        users = {}
        for role, name in [('donor', 'Демо Отправитель'), ('volunteer', 'Демо Волонтёр'),
                           ('manager', 'Демо Менеджер'), ('admin', 'Демо Администратор'),
                           ('business', 'Тойкана / Ресторан «Ала-Тоо»'), ('farmer', 'Эко-ферма «Чуй-Агро»')]:
            user, created = User.objects.get_or_create(
                email=f"{'b2b' if role == 'business' else role}@demo.savefood.test",
                defaults={'full_name': name, 'role': role, 'phone': demo_phones.get(role, ''),
                          'is_email_verified': True,
                          'is_verified': role != 'donor', 'is_staff': role == 'admin',
                          'is_superuser': role == 'admin',
                          'organization': org if role in ('volunteer', 'manager') else None,
                          'points_balance': 500 if role == 'donor' else 0},
            )
            if user.role != role:
                raise CommandError(f'Demo-email занят аккаунтом другой роли: {role}.')
            if created:
                if role in ('business', 'farmer'):
                    user.set_password('FIdWA9NE8B9QSowAm8fY')
                else:
                    user.set_unusable_password()
                user.save(update_fields=['password'])
            elif not user.phone and role in demo_phones:
                user.phone = demo_phones[role]
                user.save(update_fields=['phone'])
            users[role] = user
        if not org.manager_id:
            org.manager = users['manager']
            org.save(update_fields=['manager'])

        photos = demo_photo_names()
        for args in [
            ('demo-west-kitchen', 'Демо-столовая · Чуй', 'Социальная кухня «Запад»',
             'EDIBLE', FacilityKind.SHELTER, PHILHARMONIC, 'Пн–Сб 09:00–19:00'),
            ('demo-central-shelter', 'Демо-приют · Ахунбаева', 'Пункт горячих обедов «Эркиндик»',
             'EDIBLE', FacilityKind.SHELTER, RAILWAY, 'Ежедневно 10:00–20:00'),
            ('demo-victory-pantry', 'Демо-фонд · Манаса', 'Продуктовый пункт «Победа»',
             'EDIBLE', FacilityKind.SHELTER, VICTORY, 'Вт–Вс 10:00–18:00'),
            ('demo-market-organics', 'Демо-ферма · Аламедин', 'Приём овощных остатков «Базар»',
             'RECYCLING', FacilityKind.FARM, OSH_BAZAAR, 'Вт–Вс 08:00–17:00'),
            ('demo-compost', 'Демо-компост · юг Бишкека', 'Компостный пункт «Фрунзе»',
             'RECYCLING', FacilityKind.COMPOST, FRUNZE, 'Пн–Сб 09:00–18:00'),
        ]:
            update_demo_point(*args)
        station, _ = DropoffPoint.objects.get_or_create(
            code='station_01',
            defaults={
                'name': 'Умный эко-бокс SaveFood №1 — Бишкек',
                'type': DropoffPointType.SMART_BOX,
                'facility_kind': FacilityKind.SMART_BOX,
                'address': 'Бишкек, проспект Чуй, 155 (Умный эко-бокс №1)',
                'latitude': '42.874600',
                'longitude': '74.569800',
                'working_hours': '24/7',
            },
        )
        DropoffPoint.objects.filter(pk=station.pk).update(is_full=False, fill_percent=0)
        rewards = [
            ('Народный', 'Демо: скидка 200 сом на продукты', 300),
            ('Sierra Coffee', 'Демо: кофе и круассан', 150),
            ('Технодом', 'Демо: сертификат 500 сом', 700),
            ('SaveFood', 'Демо: эко-шоппер', 250),
            ('SaveFood', 'Демо: многоразовая бутылка', 400),
            ('SaveFood', 'Демо: набор для домашнего компоста', 600),
        ]
        for sponsor, title, cost in rewards:
            Reward.objects.get_or_create(title=title, sponsor_name=sponsor, defaults={
                'points_cost': cost, 'description': 'Учебный купон для питча. Не действует на реальной кассе.',
            })
        for title, description, category, weight, location, filename in [
            ('Демо: свежий плов', 'Свежий плов, приготовлен сегодня, хранился в холодильнике.',
             'EDIBLE', 3.5, PHILHARMONIC, 'plov.jpg'),
            ('Демо: овощные очистки', 'Овощные очистки для компоста, не для употребления в пищу.',
             'RECYCLING', 4, FRUNZE, 'demo-produce.jpg'),
            ('Демо: свежие лепёшки', 'Свежая выпечка в закрытой упаковке.',
             'EDIBLE', 2, RAILWAY, 'demo-flatbread.jpg'),
        ]:
            food = update_demo_request(
                users['donor'], title, location, photos[filename],
                description=description, weight_kg=weight, pickup_time_window='11:00–17:00',
                contact_phone=demo_phones['donor'], ai_category=category, final_category=category,
                food_type='Демо-продукты', ai_comment='Демонстрационные данные. Нужен осмотр волонтёра.',
                points_reward=calculate_points_reward(category, weight),
            )
            if not food.contact_phone:
                food.contact_phone = demo_phones['donor']
                food.save(update_fields=['contact_phone'])
        from apps.impact.models import BusinessProfile, FarmerProfile
        from apps.impact.services import seed_badges, award_badges, new_pos_key
        seed_badges()
        address, lat, lng = ALA_TOO
        location = {'address': address, 'latitude': lat, 'longitude': lng}
        business, business_created = BusinessProfile.objects.get_or_create(
            user=users['business'],
            defaults={'name': 'Тойкана / Ресторан «Ала-Тоо»', **location},
        )
        if business_created:
            new_pos_key(business)
        else:
            BusinessProfile.objects.filter(pk=business.pk).exclude(**location).update(**location)
        point = update_demo_point(
            'demo-farm', 'Эко-ферма «Чуй-Агро» (демо)', 'Приём растительного сырья «Чуй-Агро»',
            'RECYCLING', FacilityKind.FARM, ALAMEDIN, 'Пн–Сб 08:00–18:00',
        )
        FarmerProfile.objects.get_or_create(user=users['farmer'], defaults={
            'point': point, 'daily_limit_kg': 100, 'fractions': ['cattle_feed', 'poultry_feed', 'compost'],
        })
        update_demo_request(
            users['business'], 'Демо B2B: банкет завершён', ALA_TOO, photos['demo-lagman.jpg'],
            description='Порции лагмана после банкетной подачи.', weight_kg=20, status='DELIVERED',
            volunteer=users['volunteer'], final_category='EDIBLE', ai_category='EDIBLE',
            picked_up_at=timezone.now(), delivered_at=timezone.now(), points_awarded=True,
        )
        update_demo_request(
            users['business'], 'Демо B2B: овощные очистки', OSH_BAZAAR, photos['demo-produce.jpg'],
            description='Овощные очистки на компост', weight_kg=15,
            final_category='RECYCLING', ai_category='RECYCLING', points_reward=50,
        )
        for user in users.values():
            award_badges(user)
        self.stdout.write(self.style.SUCCESS('Demo-данные готовы: 6 ролей, бейджи, B2B/POS, ферма и 6 наград.'))
