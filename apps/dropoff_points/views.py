from rest_framework import viewsets
from rest_framework.permissions import AllowAny
from drf_spectacular.utils import extend_schema

from apps.users.permissions import IsAdmin
from .models import DropoffPoint
from .serializers import DropoffPointSerializer
from .filters import DropoffPointFilter


@extend_schema(tags=['Dropoff Points'])
class DropoffPointViewSet(viewsets.ModelViewSet):
    queryset = DropoffPoint.objects.select_related('farmer_profile').all()
    serializer_class = DropoffPointSerializer
    filterset_class = DropoffPointFilter
    search_fields = ['name', 'address']
    ordering_fields = ['name', 'created_at']

    def get_permissions(self):
        if self.action in ['list', 'retrieve']:
            return [AllowAny()]
        return [IsAdmin()]
