from django.db import models
from apps.base.models import TimeStampedModel


class DropoffPointType(models.TextChoices):
    EDIBLE = 'EDIBLE', 'Пункт раздачи съедобной еды (приют / фонд / столовая)'
    RECYCLING = 'RECYCLING', 'Точка переработки (ферма / компост / эко-хаб)'


class DropoffPoint(TimeStampedModel):
    name = models.CharField(max_length=255, verbose_name='Название точки')
    type = models.CharField(
        max_length=20,
        choices=DropoffPointType.choices,
        default=DropoffPointType.EDIBLE,
        verbose_name='Тип точки приёма',
    )
    address = models.CharField(max_length=255, verbose_name='Адрес')
    latitude = models.DecimalField(max_digits=9, decimal_places=6, verbose_name='Широта')
    longitude = models.DecimalField(max_digits=9, decimal_places=6, verbose_name='Долгота')
    contact_phone = models.CharField(max_length=50, blank=True, verbose_name='Контактный телефон')
    working_hours = models.CharField(max_length=100, blank=True, verbose_name='Часы работы')
    is_active = models.BooleanField(default=True, verbose_name='Активна')

    def __str__(self):
        return f'{self.name} ({self.get_type_display()})'

    class Meta:
        verbose_name = 'Точка приёма'
        verbose_name_plural = 'Точки приёма'
        ordering = ['name']
