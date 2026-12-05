from django.db import models
from django.contrib.auth.models import AbstractUser
from .managers import CustomUserManager


class CustomUser(AbstractUser):
    class Role(models.TextChoices):
        DONOR = 'donor', 'Отправитель'
        VOLUNTEER = 'volunteer', 'Волонтёр'
        MANAGER = 'manager', 'Менеджер волонтёрской организации'
        ADMIN = 'admin', 'Администратор'
        BUSINESS = 'business', 'Заведение / HoReCa'
        FARMER = 'farmer', 'Фермер / Переработчик'

    username = None
    email = models.EmailField(unique=True, verbose_name='Email')
    full_name = models.CharField(max_length=150, verbose_name='Имя и фамилия', default='')
    phone = models.CharField(max_length=30, blank=True, verbose_name='Телефон')
    role = models.CharField(max_length=30, choices=Role.choices, default=Role.DONOR, verbose_name='Роль')
    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='members',
        verbose_name='Волонтёрская организация',
    )
    points_balance = models.PositiveIntegerField(default=0, verbose_name='Баланс бонусных баллов')
    is_verified = models.BooleanField(default=False, verbose_name='Верифицирован организацией')
    avatar = models.ImageField(upload_to='avatars/', null=True, blank=True, verbose_name='Аватар')
    terms_accepted_at = models.DateTimeField(null=True, blank=True)
    liability_accepted_at = models.DateTimeField(null=True, blank=True)
    google_subject = models.CharField(max_length=255, unique=True, null=True, blank=True)
    is_email_verified = models.BooleanField(default=False, verbose_name='Email подтверждён')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='Дата создания')
    updated_at = models.DateTimeField(auto_now=True, verbose_name='Дата изменения')

    telegram_chat_id = models.CharField(max_length=30, unique=True, null=True, blank=True)
    telegram_link_code = models.CharField(max_length=64, unique=True, null=True, blank=True)
    telegram_link_expires_at = models.DateTimeField(null=True, blank=True)

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['full_name']

    objects = CustomUserManager()

    def __str__(self):
        return f'{self.role} | {self.email}'
    class Meta:
        verbose_name = 'Пользователь'
        verbose_name_plural = 'Пользователи'
        ordering = ['-created_at']


USER_ROLE_CHOICES = CustomUser.Role.choices
