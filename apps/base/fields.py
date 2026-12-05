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
