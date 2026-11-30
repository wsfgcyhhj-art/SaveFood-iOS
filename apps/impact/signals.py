from django.db.models.signals import pre_save, post_save
from django.dispatch import receiver
from apps.requests.models import FoodRequest
from apps.rewards.models import UserReward
from .services import food_changed, award_badges


@receiver(pre_save, sender=FoodRequest)
def previous_status(sender, instance, **kwargs):
    instance._old_status = sender.objects.filter(pk=instance.pk).values_list('status', flat=True).first()


@receiver(post_save, sender=FoodRequest)
def request_saved(sender, instance, created, raw=False, **kwargs):
    if not raw and (created or instance._old_status != instance.status):
        food_changed(instance, created)


@receiver(post_save, sender=UserReward)
def reward_saved(sender, instance, raw=False, **kwargs):
    if not raw:
        award_badges(instance.user)
