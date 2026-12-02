from django.db import models
from apps.base.models import TimeStampedModel


class DropoffPointType(models.TextChoices):
    EDIBLE = 'EDIBLE', 'Пункт раздачи съедобной еды (приют / фонд / столовая)'
    RECYCLING = 'RECYCLING', 'Точка переработки (ферма / компост / эко-хаб)'
    SMART_BOX = 'smart_box', 'Умный эко-бокс (Physical AI)'


class FacilityKind(models.TextChoices):
    SHELTER = 'shelter', 'Приют / столовая'
    FARM = 'farm', 'Эко-ферма'
    COMPOST = 'compost', 'Компост / биогаз'
    SMART_BOX = 'smart_box', 'Умный эко-бокс'


class DropoffPoint(TimeStampedModel):
    code = models.SlugField(
        max_length=64,
        unique=True,
        null=True,
        blank=True,
        verbose_name='Код станции',
    )
    name = models.CharField(max_length=255, verbose_name='Название точки')
    type = models.CharField(
        max_length=20,
        choices=DropoffPointType.choices,
        default=DropoffPointType.EDIBLE,
        verbose_name='Тип точки приёма',
    )
    facility_kind = models.CharField(
        max_length=20,
        choices=FacilityKind.choices,
        default=FacilityKind.SHELTER,
        verbose_name='Категория объекта',
    )
    address = models.CharField(max_length=255, verbose_name='Адрес')
    latitude = models.DecimalField(max_digits=9, decimal_places=6, verbose_name='Широта')
    longitude = models.DecimalField(max_digits=9, decimal_places=6, verbose_name='Долгота')
    daily_limit_kg = models.DecimalField(
        max_digits=9,
        decimal_places=2,
        null=True,
        blank=True,
        verbose_name='Дневной лимит приёма (кг)',
    )
    contact_phone = models.CharField(max_length=50, blank=True, verbose_name='Контактный телефон')
    working_hours = models.CharField(max_length=100, blank=True, verbose_name='Часы работы')
    is_active = models.BooleanField(default=True, verbose_name='Активна')
    is_full = models.BooleanField(default=False, verbose_name='Заполнен')
    fill_percent = models.PositiveSmallIntegerField(default=0, verbose_name='Заполненность (%)')

    def save(self, *args, **kwargs):
        if self._state.adding and self.type == DropoffPointType.RECYCLING and self.facility_kind == FacilityKind.SHELTER:
            self.facility_kind = FacilityKind.COMPOST if 'компост' in (self.name or '').lower() else FacilityKind.FARM
        elif self._state.adding and self.type == DropoffPointType.SMART_BOX and self.facility_kind == FacilityKind.SHELTER:
            self.facility_kind = FacilityKind.SMART_BOX
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.name} ({self.get_type_display()})'

    class Meta:
        verbose_name = 'Точка приёма'
        verbose_name_plural = 'Точки приёма'
        ordering = ['name']
