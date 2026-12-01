from django.conf import settings
from django.db import models
from apps.base.models import TimeStampedModel


class Organization(TimeStampedModel):
    name = models.CharField(max_length=255, unique=True, verbose_name='Название организации')
    contact_phone = models.CharField(max_length=50, verbose_name='Контактный телефон')
    description = models.TextField(blank=True, verbose_name='Описание')
    manager = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='managed_organization',
        verbose_name='Менеджер организации',
    )
    is_active = models.BooleanField(default=True, verbose_name='Активна')
    is_verified = models.BooleanField(default=True, verbose_name='Верифицирована')

    def __str__(self):
        return self.name

    class Meta:
        verbose_name = 'Волонтёрская организация'
        verbose_name_plural = 'Волонтёрские организации'
        ordering = ['name']
