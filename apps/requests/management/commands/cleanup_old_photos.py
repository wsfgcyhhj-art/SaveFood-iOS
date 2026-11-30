from django.core.management.base import BaseCommand
from apps.requests.tasks import cleanup_expired_photos_task


class Command(BaseCommand):
    help = 'Удаляет фотографии заявок старше PHOTO_RETENTION_DAYS (по умолчанию 7 дней)'

    def handle(self, *args, **options):
        result = cleanup_expired_photos_task()
        self.stdout.write(
            self.style.SUCCESS(
                f"Очистка завершена: удалено основных фото={result['deleted_main_photos']}, "
                f"дополнительных фото={result['deleted_gallery_photos']}"
            )
        )
