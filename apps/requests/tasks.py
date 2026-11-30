from datetime import timedelta
from celery import shared_task
from django.conf import settings
from django.utils import timezone

from .models import FoodRequest, FoodRequestPhoto


@shared_task
def cleanup_expired_photos_task():
    retention_days = getattr(settings, 'PHOTO_RETENTION_DAYS', 7)
    cutoff = timezone.now() - timedelta(days=retention_days)

    expired_request_photos = FoodRequestPhoto.objects.filter(created_at__lt=cutoff)
    deleted_gallery_count = 0
    for item in expired_request_photos.iterator():
        if item.image:
            item.image.delete(save=False)
        item.delete()
        deleted_gallery_count += 1

    expired_main_requests = FoodRequest.objects.filter(
        created_at__lt=cutoff,
    ).exclude(photo='').exclude(photo__isnull=True)

    deleted_main_count = 0
    for req in expired_main_requests.iterator():
        if req.photo:
            req.photo.delete(save=False)
            req.photo = None
            req.save(update_fields=['photo'])
            deleted_main_count += 1

    return {
        'deleted_gallery_photos': deleted_gallery_count,
        'deleted_main_photos': deleted_main_count,
    }
