from datetime import timedelta
from zoneinfo import ZoneInfo
import requests
from celery import shared_task
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from .models import NotificationLog, BusinessProfile
from .services import notify


@shared_task
def send_notification(log_id):
    with transaction.atomic():
        log = NotificationLog.objects.select_for_update().select_related('user').get(pk=log_id)
        if log.status not in ['pending', 'retry']:
            return log.status
        if not settings.TELEGRAM_BOT_TOKEN or not log.user.telegram_chat_id or not log.user.is_active:
            log.status = 'logged'
            log.error = 'bot_not_configured' if not settings.TELEGRAM_BOT_TOKEN else 'chat_not_linked'
        else:
            log.attempts += 1
            try:
                response = requests.post(f'https://api.telegram.org/bot{settings.TELEGRAM_BOT_TOKEN}/sendMessage',
                    json={'chat_id': log.user.telegram_chat_id, 'text': log.recipient_text}, timeout=10)
                ok = response.ok and response.json().get('ok')
                log.status = 'sent' if ok else ('failed' if response.status_code in [400, 401, 403] else 'retry')
                log.error = '' if ok else f'telegram_http_{response.status_code}'
            except (requests.RequestException, ValueError):
                log.status, log.error = 'retry', 'telegram_unavailable'
            if log.attempts >= 5 and log.status == 'retry':
                log.status = 'failed'
        log.save(update_fields=['status', 'error', 'attempts', 'updated_at'])
        return log.status


@shared_task
def dispatch_pending():
    for pk in NotificationLog.objects.filter(status__in=['pending', 'retry'],
            updated_at__lte=timezone.now()-timedelta(seconds=60)).values_list('pk', flat=True)[:100]:
        send_notification.delay(pk)


@shared_task
def pickup_reminders():
    now = timezone.localtime(timezone.now(), ZoneInfo('Asia/Bishkek'))
    for pk in BusinessProfile.objects.filter(schedule_enabled=True, user__is_active=True).values_list('pk', flat=True):
        with transaction.atomic():
            profile = BusinessProfile.objects.select_for_update().select_related('user').get(pk=pk)
            if profile.last_reminder_date == now.date() or profile.pickup_time > now.time().replace(tzinfo=None):
                continue
            profile.last_reminder_date = now.date()
            profile.save(update_fields=['last_reminder_date'])
            notify(profile.user, 'SCHEDULE', f'{profile.name}: окно забора {profile.pickup_time:%H:%M} (Бишкек). '
                   'Опубликуйте фактические остатки в B2B-кабинете.')
