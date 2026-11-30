import os
from celery import Celery
from celery.schedules import crontab

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings.base')

app = Celery('core')
app.config_from_object('django.conf:settings', namespace='CELERY')
app.autodiscover_tasks()

app.conf.beat_schedule = {
    'notification-outbox': {'task': 'apps.impact.tasks.dispatch_pending', 'schedule': 60.0},
    'business-pickup-windows': {'task': 'apps.impact.tasks.pickup_reminders', 'schedule': 60.0},
    'cleanup-expired-food-photos-daily': {
        'task': 'apps.requests.tasks.cleanup_expired_photos_task',
        'schedule': crontab(hour=3, minute=0),
    },
}
