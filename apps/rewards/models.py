import uuid
from django.conf import settings
from django.db import models
from apps.base.models import TimeStampedModel


def generate_qr_token():
    return f"SF-{uuid.uuid4().hex[:12].upper()}"


class Reward(TimeStampedModel):
    sponsor_name = models.CharField(max_length=150, verbose_name='Партнёр-спонсор')
    title = models.CharField(max_length=255, verbose_name='Название награды / купона')
    description = models.TextField(blank=True, verbose_name='Описание предложения')
    points_cost = models.PositiveIntegerField(verbose_name='Стоимость в баллах')
    image = models.ImageField(upload_to='rewards/', null=True, blank=True, verbose_name='Изображение')
    image_url = models.URLField(blank=True, verbose_name='Ссылка на изображение (опционально)')
    stock_quantity = models.PositiveIntegerField(null=True, blank=True, verbose_name='Остаток (пусто = безлимит)')
    is_active = models.BooleanField(default=True, verbose_name='Активно')

    def __str__(self):
        return f'{self.sponsor_name} | {self.title} ({self.points_cost} баллов)'

    class Meta:
        verbose_name = 'Спонсорская награда'
        verbose_name_plural = 'Спонсорские награды'
        ordering = ['points_cost', 'title']


class UserReward(TimeStampedModel):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='redeemed_rewards',
        verbose_name='Пользователь',
    )
    reward = models.ForeignKey(
        Reward,
        on_delete=models.CASCADE,
        related_name='redemptions',
        verbose_name='Награда',
    )
    points_spent = models.PositiveIntegerField(verbose_name='Списано баллов')
    qr_code_token = models.CharField(
        max_length=64,
        unique=True,
        default=generate_qr_token,
        verbose_name='Уникальный QR-токен / промокод',
    )
    is_used = models.BooleanField(default=False, verbose_name='Использован')

    def __str__(self):
        return f'{self.user.email} -> {self.reward.title} [{self.qr_code_token}]'

    class Meta:
        verbose_name = 'Выданный купон'
        verbose_name_plural = 'Выданные купоны'
        ordering = ['-created_at']
