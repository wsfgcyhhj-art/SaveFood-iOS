import os
from celery import Celery
from celery.schedules import crontab

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings.base')

app = Celery('core')
app.config_from_object('django.conf:settings', namespace='CELERY')
app.autodiscover_tasks()

app.conf.beat_schedule = {
    'cleanup-expired-food-photos-daily': {
        'task': 'apps.requests.tasks.cleanup_expired_photos_task',
        'schedule': crontab(hour=3, minute=0),
    },
}
