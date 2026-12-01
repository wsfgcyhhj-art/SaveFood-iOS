from django.contrib.auth import get_user_model
from django.db import transaction
from rest_framework import serializers

from .models import Organization

User = get_user_model()


class OrganizationSerializer(serializers.ModelSerializer):
    manager_email = serializers.EmailField(source='manager.email', read_only=True)
    manager_name = serializers.CharField(source='manager.full_name', read_only=True)
    volunteers_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Organization
        fields = [
            'id', 'name', 'contact_phone', 'description',
            'manager', 'manager_email', 'manager_name',
            'is_active', 'is_verified', 'volunteers_count', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at', 'volunteers_count']


class AdminOrganizationCreateSerializer(serializers.ModelSerializer):
    manager_email = serializers.EmailField(write_only=True)
    manager_full_name = serializers.CharField(max_length=150, write_only=True)
    manager_phone = serializers.CharField(max_length=30, write_only=True, required=False, allow_blank=True)
    manager_password = serializers.CharField(write_only=True, min_length=8)

    class Meta:
        model = Organization
        fields = [
            'id', 'name', 'contact_phone', 'description', 'is_active',
            'manager_email', 'manager_full_name', 'manager_phone', 'manager_password',
            'created_at',
        ]
        read_only_fields = ['id', 'created_at']

    def validate_manager_email(self, value):
        if User.objects.filter(email=value).exists():
            raise serializers.ValidationError('Пользователь с таким email уже существует.')
        return value

    def create(self, validated_data):
        manager_email = validated_data.pop('manager_email')
        manager_full_name = validated_data.pop('manager_full_name')
        manager_phone = validated_data.pop('manager_phone', validated_data.get('contact_phone', ''))
        manager_password = validated_data.pop('manager_password')

        with transaction.atomic():
            organization = Organization.objects.create(**validated_data)
            manager = User.objects.create_user(
                email=manager_email,
                full_name=manager_full_name,
                password=manager_password,
                phone=manager_phone,
                role=User.Role.MANAGER,
                organization=organization,
                is_verified=True,
                is_email_verified=True,
                is_active=True,
            )
            organization.manager = manager
            organization.save(update_fields=['manager'])
            return organization


class VolunteerCreateSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)

    class Meta:
        model = User
        fields = ['id', 'email', 'full_name', 'phone', 'password', 'is_active', 'is_verified', 'created_at']
        read_only_fields = ['id', 'is_active', 'is_verified', 'created_at']

    def create(self, validated_data):
        password = validated_data.pop('password')
        organization = self.context['organization']
        volunteer = User.objects.create_user(
            password=password,
            role=User.Role.VOLUNTEER,
            organization=organization,
            is_verified=True,
            is_email_verified=True,
            is_active=True,
            **validated_data,
        )
        return volunteer


class VolunteerListSerializer(serializers.ModelSerializer):
    organization_name = serializers.CharField(source='organization.name', read_only=True)
    delivered_count = serializers.IntegerField(read_only=True, default=0)
    active_requests_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = User
        fields = [
            'id', 'email', 'full_name', 'phone', 'role',
            'organization', 'organization_name', 'is_verified',
            'is_active', 'delivered_count', 'active_requests_count', 'created_at',
        ]
        read_only_fields = fields
