from django.apps import AppConfig


class ImpactConfig(AppConfig):
    name = 'apps.impact'
    verbose_name = 'Достижения и партнёры'

    def ready(self):
        from . import signals  # noqa: F401
