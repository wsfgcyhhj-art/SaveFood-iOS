import django_filters
from .models import DropoffPoint


class DropoffPointFilter(django_filters.FilterSet):
    type = django_filters.CharFilter(field_name='type', lookup_expr='iexact')
    is_active = django_filters.BooleanFilter(field_name='is_active')

    class Meta:
        model = DropoffPoint
        fields = ['type', 'is_active']
