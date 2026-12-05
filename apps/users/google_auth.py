from functools import partial

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.utils import timezone
from google.auth.exceptions import GoogleAuthError, TransportError
from google.auth.transport.requests import Request
from google.oauth2 import id_token
from rest_framework import serializers
from rest_framework.exceptions import APIException

from apps.base.fields import TERMS_REQUIRED

User = get_user_model()


class GoogleUnavailable(APIException):
    status_code = 503
    default_detail = 'Google временно недоступен. Повторите вход позже.'


def verified_claims(credential, client_id):
    try:
        claims = id_token.verify_oauth2_token(credential, partial(Request(), timeout=5), client_id)
    except TransportError as exc:
        raise GoogleUnavailable() from exc
    except (ValueError, GoogleAuthError) as exc:
        raise serializers.ValidationError({'detail': 'Недействительный токен Google.'}) from exc

    email, subject = claims.get('email'), claims.get('sub')
    if (claims.get('iss') not in ('accounts.google.com', 'https://accounts.google.com')
            or claims.get('email_verified') is not True
            or not isinstance(email, str) or len(email) > 254
            or not isinstance(subject, str) or not 1 <= len(subject) <= 255):
        raise serializers.ValidationError({'detail': 'Не удалось подтвердить аккаунт Google.'})
    try:
        validate_email(email)
    except DjangoValidationError as exc:
        raise serializers.ValidationError({'detail': 'Некорректный email в аккаунте Google.'}) from exc
    return claims


def ensure_active(user):
    if not user.is_active:
        raise serializers.ValidationError({'detail': 'Аккаунт заблокирован.'})


def resolve_google_user(claims, role=User.Role.DONOR, terms_accepted=False):
    subject = claims['sub']
    email = claims['email'].lower()
    try:
        with transaction.atomic():
            users = User.objects.select_for_update()
            user = users.filter(google_subject=subject).first()
            if user:
                ensure_active(user)
                return user, False

            matches = list(users.filter(email__iexact=email).order_by('pk')[:2])
            if matches:
                user = matches[0]
                ensure_active(user)
                # Google can verify current ownership of Gmail and Workspace addresses.
                if (len(matches) != 1 or user.google_subject
                        or not (email.endswith('@gmail.com') or claims.get('hd'))):
                    raise serializers.ValidationError({
                        'detail': 'Этот адрес нельзя автоматически связать с Google. Войдите по email.',
                    })
                user.google_subject = subject
                fields = ['google_subject']
                if not user.is_email_verified:
                    user.is_email_verified = True
                    # Discard any password set before the local address was verified.
                    user.set_unusable_password()
                    fields.extend(['is_email_verified', 'password'])
                user.save(update_fields=fields)
                return user, False

            if not terms_accepted:
                raise serializers.ValidationError({'detail': TERMS_REQUIRED, 'code': 'terms_required'})
            full_name = str(claims.get('name') or '').strip() or email
            return User.objects.create_user(
                email=email,
                full_name=full_name[:150],
                role=role,
                google_subject=subject,
                is_email_verified=True,
                is_verified=role == User.Role.VOLUNTEER,
                terms_accepted_at=timezone.now(),
            ), True
    except IntegrityError as exc:
        raise serializers.ValidationError({'detail': 'Аккаунт был обновлён. Повторите вход через Google.'}) from exc
