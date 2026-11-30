import django_filters
from .models import FoodRequest


class FoodRequestFilter(django_filters.FilterSet):
    status = django_filters.CharFilter(field_name='status', lookup_expr='iexact')
    ai_category = django_filters.CharFilter(field_name='ai_category', lookup_expr='iexact')
    final_category = django_filters.CharFilter(field_name='final_category', lookup_expr='iexact')
    donor = django_filters.NumberFilter(field_name='donor_id')
    volunteer = django_filters.NumberFilter(field_name='volunteer_id')

    class Meta:
        model = FoodRequest
        fields = ['status', 'ai_category', 'final_category', 'donor', 'volunteer']
