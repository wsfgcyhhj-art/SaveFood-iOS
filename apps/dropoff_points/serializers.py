from rest_framework import serializers
from .models import DropoffPoint


class DropoffPointSerializer(serializers.ModelSerializer):
    lat = serializers.DecimalField(source='latitude', max_digits=9, decimal_places=6, read_only=True)
    lng = serializers.DecimalField(source='longitude', max_digits=9, decimal_places=6, read_only=True)
    is_farmer_point = serializers.SerializerMethodField()

    def get_is_farmer_point(self, obj) -> bool:
        return hasattr(obj, 'farmer_profile')

    class Meta:
        model = DropoffPoint
        fields = [
            'id', 'code', 'name', 'type', 'facility_kind', 'address',
            'latitude', 'longitude', 'lat', 'lng', 'daily_limit_kg',
            'contact_phone', 'working_hours', 'is_active', 'is_full', 'fill_percent',
            'is_farmer_point', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'lat', 'lng', 'is_farmer_point', 'created_at', 'updated_at']
