from rest_framework import serializers
from .models import DropoffPoint


class DropoffPointSerializer(serializers.ModelSerializer):
    lat = serializers.DecimalField(source='latitude', max_digits=9, decimal_places=6, read_only=True)
    lng = serializers.DecimalField(source='longitude', max_digits=9, decimal_places=6, read_only=True)

    class Meta:
        model = DropoffPoint
        fields = [
            'id', 'name', 'type', 'address',
            'latitude', 'longitude', 'lat', 'lng',
            'contact_phone', 'working_hours', 'is_active',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'lat', 'lng', 'created_at', 'updated_at']
