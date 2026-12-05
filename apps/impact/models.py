from django.conf import settings
from django.db import models
from apps.base.models import TimeStampedModel


class Badge(models.Model):
    code = models.SlugField(unique=True)
    icon = models.CharField(max_length=20)
    name = models.CharField(max_length=100)
    description = models.CharField(max_length=255)
    metric = models.CharField(max_length=30, choices=[(x, x) for x in (
        'first_request', 'saved_kg', 'deliveries', 'recycling', 'redemptions')])
    target = models.DecimalField(max_digits=9, decimal_places=2, default=1)

    class Meta:
        ordering = ['id']


class UserBadge(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    badge = models.ForeignKey(Badge, on_delete=models.CASCADE)
    awarded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'badge'], name='unique_user_badge')]


class NotificationLog(TimeStampedModel):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    food_request = models.ForeignKey('requests.FoodRequest', null=True, blank=True, on_delete=models.SET_NULL)
    event = models.CharField(max_length=30)
    text = models.TextField()
    status = models.CharField(max_length=20, default='pending')
    attempts = models.PositiveSmallIntegerField(default=0)
    error = models.CharField(max_length=100, blank=True)

    @property
    def recipient_text(self):
        if self.event != 'CREATED':
            return self.text
        # Old notifications can still be visible in history or waiting in the outbox.
        return '\n'.join(
            line for line in self.text.split('\n') if not line.startswith('Телефон отправителя: ')
        )

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'food_request', 'event'], name='unique_food_notification')]
        ordering = ['-created_at']


class BusinessProfile(TimeStampedModel):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    name = models.CharField(max_length=150)
    address = models.CharField(max_length=255, default='Бишкек')
    latitude = models.DecimalField(max_digits=9, decimal_places=6, default='42.874600')
    longitude = models.DecimalField(max_digits=9, decimal_places=6, default='74.569800')
    pickup_time = models.TimeField(default='22:30')
    schedule_enabled = models.BooleanField(default=False)
    last_reminder_date = models.DateField(null=True, blank=True)
    pos_key_hash = models.CharField(max_length=64, blank=True, db_index=True)
    pos_key_hint = models.CharField(max_length=20, blank=True)


class POSSync(models.Model):
    business = models.ForeignKey(BusinessProfile, on_delete=models.CASCADE)
    reference = models.CharField(max_length=100)
    payload_hash = models.CharField(max_length=64)
    request_ids = models.JSONField(default=list)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['business', 'reference'], name='unique_pos_reference')]


class FarmerProfile(TimeStampedModel):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    point = models.OneToOneField('dropoff_points.DropoffPoint', on_delete=models.CASCADE, related_name='farmer_profile')
    daily_limit_kg = models.DecimalField(max_digits=9, decimal_places=2, default=100)
    fractions = models.JSONField(default=list)


class FarmerReceipt(TimeStampedModel):
    farmer = models.ForeignKey(FarmerProfile, on_delete=models.CASCADE)
    food_request = models.OneToOneField('requests.FoodRequest', on_delete=models.CASCADE)
    fraction = models.CharField(max_length=20)
    weight_kg = models.DecimalField(max_digits=7, decimal_places=2)


class PointsAdjustment(TimeStampedModel):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='points_adjustments',
        verbose_name='Пользователь',
    )
    admin = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='issued_points_adjustments',
        verbose_name='Администратор',
    )
    delta = models.IntegerField(verbose_name='Изменение баллов')
    balance_before = models.PositiveIntegerField(verbose_name='Баланс до')
    balance_after = models.PositiveIntegerField(verbose_name='Баланс после')
    reason = models.CharField(max_length=255, verbose_name='Причина корректировки')

    class Meta:
        verbose_name = 'Корректировка баллов'
        verbose_name_plural = 'Корректировки баллов'
        ordering = ['-created_at']


class VolunteerPatronage(TimeStampedModel):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='patronages',
        verbose_name='Волонтёр',
    )
    business = models.ForeignKey(
        BusinessProfile,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name='patrons',
        verbose_name='Заведение',
    )
    district = models.CharField(max_length=80, blank=True, default='', verbose_name='Район Бишкека')

    class Meta:
        verbose_name = 'Шефство волонтёра'
        verbose_name_plural = 'Шефства волонтёров'
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'business'],
                condition=models.Q(business__isnull=False),
                name='unique_patronage_business',
            ),
            models.UniqueConstraint(
                fields=['user', 'district'],
                condition=~models.Q(district=''),
                name='unique_patronage_district',
            ),
        ]
