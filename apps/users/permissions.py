from rest_framework.permissions import BasePermission


class IsAdmin(BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and (request.user.role == 'admin' or request.user.is_superuser)
        )


class IsAdminConsole(BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.is_active
            and (
                request.user.role == 'admin'
                or request.user.is_superuser
                or request.user.is_staff
            )
        )


class IsManager(BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == 'manager'
        )


class IsManagerOrAdmin(BasePermission):
    ALLOWED = ('manager', 'admin')

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and (request.user.role in self.ALLOWED or request.user.is_superuser)
        )


class IsVolunteer(BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == 'volunteer'
            and request.user.is_active
            and request.user.is_verified
        )


class IsVolunteerOrAbove(BasePermission):
    ALLOWED = ('volunteer', 'manager', 'admin')

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and (request.user.role in self.ALLOWED or request.user.is_superuser)
        )


class IsDonorOrAbove(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)
