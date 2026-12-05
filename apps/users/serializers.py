import re
from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import serializers
from rest_framework_simplejwt.tokens import RefreshToken

from apps.base.fields import AcceptedConsentField, TERMS_REQUIRED

User = get_user_model()
PHONE_ALLOWED_RE = re.compile(r'^[+\d\s\-()]+$')
PUBLIC_REGISTER_ROLES = (User.Role.DONOR, User.Role.VOLUNTEER)
PUBLIC_REGISTER_ROLE_CHOICES = [(role.value, role.label) for role in PUBLIC_REGISTER_ROLES]


class EmptySerializer(serializers.Serializer):
    pass


class DemoLoginSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=User.Role.choices)


class RegisterSerializer(serializers.ModelSerializer):
    terms_accepted = AcceptedConsentField(TERMS_REQUIRED, write_only=True)
    password = serializers.CharField(write_only=True, min_length=8)
    password2 = serializers.CharField(write_only=True, required=False, allow_blank=True)
    phone = serializers.CharField(max_length=30, required=False, allow_blank=True)
    role = serializers.ChoiceField(
        choices=PUBLIC_REGISTER_ROLE_CHOICES,
        required=False,
        default=User.Role.DONOR,
    )

    class Meta:
        model = User
        fields = ['email', 'full_name', 'phone', 'role', 'password', 'password2', 'terms_accepted']

    def validate_full_name(self, value):
        cleaned = (value or '').strip()
        if not cleaned:
            raise serializers.ValidationError('Укажите имя.')
        return cleaned

    def validate_phone(self, value):
        cleaned = (value or '').strip()
        if not cleaned:
            return ''
        digits = ''.join(ch for ch in cleaned if ch.isdigit())
        if not PHONE_ALLOWED_RE.match(cleaned) or not (7 <= len(digits) <= 15):
            raise serializers.ValidationError('Укажите корректный номер телефона (например, +996 555 123 456).')
        return cleaned

    def validate(self, data):
        raw_role = self.initial_data.get('role', User.Role.DONOR)
        if raw_role not in PUBLIC_REGISTER_ROLES:
            raise serializers.ValidationError({'role': 'Роль назначается администратором или менеджером.'})
        password2 = data.get('password2')
        if password2 not in (None, '') and data['password'] != password2:
            raise serializers.ValidationError({'password2': 'Пароли не совпадают'})
        return data

    def create(self, validated_data):
        validated_data.pop('password2', None)
        validated_data.pop('terms_accepted')
        validated_data['terms_accepted_at'] = timezone.now()
        password = validated_data.pop('password')
        role = validated_data.get('role') or User.Role.DONOR
        validated_data['role'] = role
        if role == User.Role.VOLUNTEER:
            validated_data['is_verified'] = True
        if not getattr(settings, 'REQUIRE_EMAIL_VERIFICATION', False):
            validated_data['is_email_verified'] = True
        user = User(**validated_data)
        user.set_password(password)
        user.save()
        return user


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

    def validate(self, data):
        from django.contrib.auth import authenticate
        user = authenticate(email=data['email'], password=data['password'])
        if not user:
            raise serializers.ValidationError('Неверный email или пароль')
        if not user.is_active:
            raise serializers.ValidationError('Аккаунт заблокирован')
        if not user.is_email_verified:
            raise serializers.ValidationError('Email не подтверждён. Проверьте почту и введите код.')
        tokens = RefreshToken.for_user(user)
        return {
            'access': str(tokens.access_token),
            'refresh': str(tokens),
            'user_id': user.id,
            'role': user.role,
            'full_name': user.full_name,
            'points_balance': user.points_balance,
            'organization_id': user.organization_id,
        }


class UserProfileSerializer(serializers.ModelSerializer):
    organization_name = serializers.CharField(source='organization.name', read_only=True)

    class Meta:
        model = User
        fields = [
            'id', 'email', 'full_name', 'phone', 'role',
            'organization', 'organization_name', 'points_balance',
            'is_verified', 'is_staff', 'avatar', 'is_email_verified', 'terms_accepted_at', 'liability_accepted_at', 'created_at',
        ]
        read_only_fields = [
            'id', 'email', 'role', 'organization', 'organization_name',
            'points_balance', 'is_verified', 'is_staff', 'is_email_verified', 'terms_accepted_at', 'liability_accepted_at', 'created_at',
        ]


class UserShortInfoSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ['id', 'full_name', 'email', 'phone', 'role', 'points_balance']


class UserAdminSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = [
            'id', 'email', 'full_name', 'phone', 'role',
            'organization', 'points_balance', 'is_verified',
            'is_active', 'is_email_verified', 'created_at',
        ]
        read_only_fields = ['id', 'email', 'created_at']


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8)

    def validate_old_password(self, value):
        user = self.context['request'].user
        if not user.check_password(value):
            raise serializers.ValidationError('Неверный текущий пароль')
        return value

    def save(self):
        from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken
        user = self.context['request'].user
        user.set_password(self.validated_data['new_password'])
        user.save()
        for token in OutstandingToken.objects.filter(user=user):
            BlacklistedToken.objects.get_or_create(token=token)


class VerifyEmailSerializer(serializers.Serializer):
    email = serializers.EmailField()
    code = serializers.CharField(max_length=6)


class SendOTPSerializer(serializers.Serializer):
    email = serializers.EmailField(help_text="Email на который будет отправлен код подтверждения")


class AuthConfigSerializer(serializers.Serializer):
    google_client_id = serializers.CharField(allow_blank=True)
    google_auth_enabled = serializers.BooleanField()


class GoogleSignInSerializer(serializers.Serializer):
    credential = serializers.CharField(max_length=8192, write_only=True)
    role = serializers.ChoiceField(choices=PUBLIC_REGISTER_ROLE_CHOICES, default=User.Role.DONOR)
    terms_accepted = serializers.BooleanField(required=False, default=False)


class GoogleSignInResponseSerializer(serializers.Serializer):
    access = serializers.CharField()
    refresh = serializers.CharField()
    user = UserProfileSerializer()
    is_new_user = serializers.BooleanField()


class GoogleRedirectSerializer(serializers.Serializer):
    authorization_url = serializers.URLField(read_only=True, help_text="URL для перенаправления на авторизацию Google")


class ForgotPasswordSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def validate_email(self, value):
        return value


class ResetPasswordSerializer(serializers.Serializer):
    email = serializers.EmailField()
    code = serializers.CharField(max_length=6)
    new_password = serializers.CharField(write_only=True, min_length=8)
    new_password_confirm = serializers.CharField(write_only=True)

    def validate(self, data):
        if data.get('new_password') != data.get('new_password_confirm'):
            raise serializers.ValidationError({'new_password_confirm': 'Пароли не совпадают'})
        return data
