from django.utils import timezone
from rest_framework import serializers


LIABILITY_REQUIRED = 'Необходимо подтвердить ответственность отправителя за качество и безопасность продуктов'
TERMS_REQUIRED = 'Необходимо принять Условия использования и Политику конфиденциальности.'


class AcceptedConsentField(serializers.BooleanField):
    def __init__(self, message, **kwargs):
        super().__init__(**kwargs)
        self.error_messages.update(dict.fromkeys(('required', 'invalid', 'null'), message))

    def to_internal_value(self, data):
        if not super().to_internal_value(data):
            self.fail('invalid')
        return True


class SenderLiabilityMixin:
    def validate(self, attrs):
        user = self.context['request'].user
        explicit = attrs.get('sender_liability_accepted') is True
        accepted = user.is_authenticated and (user.terms_accepted_at or user.liability_accepted_at)
        if not explicit and not accepted:
            raise serializers.ValidationError({
                'detail': LIABILITY_REQUIRED,
                'code': 'sender_liability_required',
            })
        if explicit and user.is_authenticated and not accepted:
            now = timezone.now()
            type(user).objects.filter(pk=user.pk, liability_accepted_at__isnull=True).update(
                liability_accepted_at=now,
            )
        attrs['sender_liability_accepted'] = True
        return super().validate(attrs)
