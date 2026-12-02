from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.files import File
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.dropoff_points.models import DropoffPoint, DropoffPointType, FacilityKind
from apps.organizations.models import Organization
from apps.requests.ai_service import calculate_points_reward
from apps.requests.models import FoodRequest
from apps.rewards.models import Reward


class Command(BaseCommand):
    help = 'Создать demo-данные без сброса существующих балансов и статусов.'

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEMO_ENABLED:
            raise CommandError('Для тестовой среды установите DEMO_ENABLED=True.')
        User = get_user_model()
        org, _ = Organization.objects.get_or_create(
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

        # Demo facilities at Bishkek-area coordinates, not confirmed real collection partners.
        points = [
            ('Демо-столовая · Чуй', 'EDIBLE', 'Бишкек, район проспекта Чуй', '42.876200', '74.590300'),
            ('Демо-приют · Ахунбаева', 'EDIBLE', 'Бишкек, район улицы Ахунбаева', '42.837300', '74.596500'),
            ('Демо-фонд · Манаса', 'EDIBLE', 'Бишкек, район проспекта Манаса', '42.866800', '74.586500'),
            ('Демо-ферма · Аламедин', 'RECYCLING', 'Аламудун, пригород Бишкека', '42.910150', '74.636700'),
            ('Демо-компост · юг Бишкека', 'RECYCLING', 'Южная окраина Бишкека', '42.803500', '74.609500'),
        ]
        for name, kind, address, lat, lng in points:
            DropoffPoint.objects.get_or_create(name=name, defaults={
                'type': kind, 'address': address, 'latitude': lat, 'longitude': lng,
                'working_hours': 'Демо, по договорённости',
            })
        DropoffPoint.objects.update_or_create(
            code='station_01',
            defaults={
                'name': 'Умный эко-бокс SaveFood №1 — Бишкек',
                'type': DropoffPointType.SMART_BOX,
                'facility_kind': FacilityKind.SMART_BOX,
                'address': 'Бишкек, проспект Чуй, 155 (Умный эко-бокс №1)',
                'latitude': '42.874600',
                'longitude': '74.569800',
                'working_hours': '24/7',
                'is_active': True,
                'is_full': False,
                'fill_percent': 0,
            },
        )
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
        for title, description, category, weight, lat, lng in [
            ('Демо: свежий плов', 'Свежий плов, приготовлен сегодня, хранился в холодильнике.', 'EDIBLE', 3.5, '42.870600', '74.589800'),
            ('Демо: овощные очистки', 'Овощные очистки для компоста, не для употребления в пищу.', 'RECYCLING', 4, '42.878600', '74.604800'),
            ('Демо: свежие лепёшки', 'Свежая выпечка в закрытой упаковке.', 'EDIBLE', 2, '42.849600', '74.593800'),
        ]:
            food, created = FoodRequest.objects.get_or_create(donor=users['donor'], title=title, defaults={
                'description': description, 'weight_kg': weight, 'latitude': lat, 'longitude': lng,
                'address': 'Бишкек, демонстрационный адрес', 'pickup_time_window': 'По договорённости',
                'contact_phone': demo_phones['donor'],
                'ai_category': category, 'final_category': category, 'food_type': 'Демо-продукты',
                'ai_comment': 'Демонстрационные данные. Нужен осмотр волонтёра.',
                'points_reward': calculate_points_reward(category, weight),
            })
            if not created and not food.contact_phone:
                food.contact_phone = demo_phones['donor']
                food.save(update_fields=['contact_phone'])
            photo = Path(settings.BASE_DIR) / 'frontend/assets/plov.jpg'
            if created and photo.exists() and category == 'EDIBLE':
                with photo.open('rb') as image:
                    food.photo.save('demo-food.jpg', File(image))
        from apps.impact.models import BusinessProfile, FarmerProfile
        from apps.impact.services import seed_badges, award_badges, new_pos_key
        from django.utils import timezone
        seed_badges()
        business, business_created = BusinessProfile.objects.get_or_create(user=users['business'], defaults={
            'name': 'Тойкана / Ресторан «Ала-Тоо»', 'address': 'Бишкек, проспект Чуй (демо)',
            'latitude': '42.876200', 'longitude': '74.590300',
        })
        if business_created:
            new_pos_key(business)
        point, _ = DropoffPoint.objects.get_or_create(name='Эко-ферма «Чуй-Агро» (демо)', defaults={
            'type': 'RECYCLING', 'address': 'Чуйская область, Аламудун (демо)',
            'latitude': '42.910150', 'longitude': '74.636700', 'working_hours': '08:00–23:00',
        })
        FarmerProfile.objects.get_or_create(user=users['farmer'], defaults={
            'point': point, 'daily_limit_kg': 100, 'fractions': ['cattle_feed', 'poultry_feed', 'compost'],
        })
        FoodRequest.objects.get_or_create(donor=users['business'], title='Демо B2B: банкет завершён', defaults={
            'description': 'Учебная история отгрузки', 'weight_kg': 20, 'status': 'DELIVERED',
            'volunteer': users['volunteer'], 'latitude': business.latitude, 'longitude': business.longitude,
            'address': business.address, 'final_category': 'EDIBLE', 'ai_category': 'EDIBLE',
            'picked_up_at': timezone.now(), 'delivered_at': timezone.now(), 'points_awarded': True,
        })
        FoodRequest.objects.get_or_create(donor=users['business'], title='Демо B2B: овощные очистки', defaults={
            'description': 'Овощные очистки на компост', 'weight_kg': 15,
            'latitude': business.latitude, 'longitude': business.longitude, 'address': business.address,
            'final_category': 'RECYCLING', 'ai_category': 'RECYCLING', 'points_reward': 50,
        })
        for user in users.values():
            award_badges(user)
        self.stdout.write(self.style.SUCCESS('Demo-данные готовы: 6 ролей, бейджи, B2B/POS, ферма и 6 наград.'))
