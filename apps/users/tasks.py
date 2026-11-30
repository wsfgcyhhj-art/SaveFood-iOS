import socket
from celery import shared_task
from django.core.mail import send_mail
from django.conf import settings

orig_getaddrinfo = socket.getaddrinfo


def getaddrinfo_ipv4_only(host, port, family=0, type=0, proto=0, flags=0):
    return orig_getaddrinfo(host, port, socket.AF_INET, type, proto, flags)


socket.getaddrinfo = getaddrinfo_ipv4_only


@shared_task
def send_otp_email_task(email, otp_code, is_reset=False):
    if is_reset:
        subject = 'Код для сброса пароля SaveFood'
        message = f'Ваш код для сброса пароля: {otp_code}'
    else:
        subject = 'Код подтверждения регистрации SaveFood'
        message = f'Ваш код подтверждения: {otp_code}'
    from_email = settings.EMAIL_HOST_USER or 'noreply@savefood.kg'

    send_mail(
        subject=subject,
        message=message,
        from_email=from_email,
        recipient_list=[email],
        fail_silently=False,
    )
