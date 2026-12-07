from django.conf import settings
from django.db import models
from apps.base.models import TimeStampedModel


class SuitabilityCategory(models.TextChoices):
    EDIBLE = 'EDIBLE', 'Съедобно'
    RECYCLING = 'RECYCLING', 'На переработку (компост / корм животным)'


REQUEST_CATEGORY_CHOICES = [
    *SuitabilityCategory.choices,
    ('NOT_FOOD', 'Не является едой'),
]


class FoodRequestStatus(models.TextChoices):
    CREATED = 'CREATED', 'Создана'
    READY_FOR_PICKUP = 'READY_FOR_PICKUP', 'Готова к забору'
    ACCEPTED = 'ACCEPTED', 'Принята волонтёром'
    PICKED_UP = 'PICKED_UP', 'Забрана'
    DELIVERED = 'DELIVERED', 'Доставлена'
    CANCELLED = 'CANCELLED', 'Отменена'


class StorageRequirement(models.TextChoices):
    ROOM_TEMP = 'ROOM_TEMP', 'Хранение при комнатной температуре'
    FRIDGE = 'FRIDGE', 'Требуется холодильник +2…+6°C'
    FREEZER = 'FREEZER', 'Заморозка'


class FoodRequest(TimeStampedModel):
    donor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='donated_food_requests',
        verbose_name='Отправитель',
    )
    volunteer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_food_requests',
        verbose_name='Волонтёр',
    )
    dropoff_point = models.ForeignKey(
        'dropoff_points.DropoffPoint',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='food_requests',
        verbose_name='Точка приёма',
    )
    photo = models.ImageField(
        upload_to='requests/photos/',
        null=True,
        blank=True,
        verbose_name='Основное фото еды',
    )
    title = models.CharField(max_length=255, blank=True, verbose_name='Название блюд / продуктов')
    description = models.TextField(verbose_name='Подробное описание')
    weight_kg = models.DecimalField(max_digits=7, decimal_places=2, default=1.00, verbose_name='Вес (кг)')
    portions = models.PositiveIntegerField(null=True, blank=True, verbose_name='Количество порций')
    expiry_info = models.CharField(max_length=255, blank=True, verbose_name='Дата приготовления / срок годности')
    storage_conditions = models.CharField(max_length=255, blank=True, verbose_name='Условия хранения')
    pickup_time_window = models.CharField(max_length=255, blank=True, verbose_name='Временное окно забора')
    sender_liability_accepted = models.BooleanField(default=False)
    sender_liability_accepted_at = models.DateTimeField(null=True, blank=True)
    contact_phone = models.CharField(max_length=30, blank=True, default='', verbose_name='Контактный телефон')
    food_type = models.CharField(max_length=100, blank=True, verbose_name='Тип продукта (ИИ)')
    ai_category = models.CharField(
        max_length=20,
        choices=REQUEST_CATEGORY_CHOICES,
        default=SuitabilityCategory.EDIBLE,
        verbose_name='Категория пригодности (ИИ)',
    )
    final_category = models.CharField(
        max_length=20,
        choices=REQUEST_CATEGORY_CHOICES,
        default=SuitabilityCategory.EDIBLE,
        verbose_name='Итоговая категория пригодности',
    )
    ai_comment = models.TextField(blank=True, verbose_name='Комментарий-обоснование ИИ')
    storage_requirement = models.CharField(
        max_length=20,
        choices=StorageRequirement.choices,
        default=StorageRequirement.ROOM_TEMP,
        verbose_name='Режим хранения (ИИ)',
    )
    safe_window_hours = models.PositiveSmallIntegerField(
        default=6,
        verbose_name='Безопасное окно забора (ч)',
    )
    estimated_portions = models.PositiveIntegerField(
        default=0,
        verbose_name='Оценка порций (ИИ)',
    )
    points_reward = models.PositiveIntegerField(default=50, verbose_name='Награда в баллах')
    points_awarded = models.BooleanField(default=False, verbose_name='Баллы начислены')
    latitude = models.DecimalField(max_digits=9, decimal_places=6, verbose_name='Широта')
    longitude = models.DecimalField(max_digits=9, decimal_places=6, verbose_name='Долгота')
    address = models.CharField(max_length=255, verbose_name='Адрес')
    status = models.CharField(
        max_length=20,
        choices=FoodRequestStatus.choices,
        default=FoodRequestStatus.CREATED,
        verbose_name='Статус',
    )
    accepted_at = models.DateTimeField(null=True, blank=True, verbose_name='Время принятия')
    picked_up_at = models.DateTimeField(null=True, blank=True, verbose_name='Время забора')
    delivered_at = models.DateTimeField(null=True, blank=True, verbose_name='Время доставки')
    box_opened_at = models.DateTimeField(null=True, blank=True)
    sender_liability_version = models.PositiveIntegerField(default=0)
    delivery_photo = models.ImageField(
        upload_to='requests/deliveries/',
        null=True,
        blank=True,
        verbose_name='Фото подтверждения доставки',
    )
    delivery_lat = models.DecimalField(
        max_digits=9, decimal_places=6, null=True, blank=True, verbose_name='Широта при доставке',
    )
    delivery_lng = models.DecimalField(
        max_digits=9, decimal_places=6, null=True, blank=True, verbose_name='Долгота при доставке',
    )
    delivery_distance_m = models.PositiveIntegerField(
        null=True, blank=True, verbose_name='Дистанция до точки приёма (м)',
    )
    gps_verified = models.BooleanField(default=False, verbose_name='GPS подтверждён (≤ 500 м)')

    def save(self, *args, **kwargs):
        if not self.final_category and self.ai_category:
            self.final_category = self.ai_category
        super().save(*args, **kwargs)

    def __str__(self):
        return f'#{self.id} | {self.final_category} | {self.status}'

    class Meta:
        verbose_name = 'Заявка на еду'
        verbose_name_plural = 'Заявки на еду'
        ordering = ['-created_at']


class FoodRequestPhoto(models.Model):
    food_request = models.ForeignKey(
        FoodRequest,
        on_delete=models.CASCADE,
        related_name='photos',
        verbose_name='Заявка',
    )
    image = models.ImageField(upload_to='requests/photos/', verbose_name='Фото')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='Дата загрузки')

    def __str__(self):
        return f'Фото {self.id} -> заявка {self.food_request_id}'

    class Meta:
        verbose_name = 'Фото заявки'
        verbose_name_plural = 'Фото заявок'
