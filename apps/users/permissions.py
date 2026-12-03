from rest_framework.permissions import BasePermission


def is_verified_active_volunteer(user) -> bool:
    if not (user and user.is_authenticated and user.is_active):
        return False
    if user.role != 'volunteer' or not user.is_verified:
        return False
    return not (user.organization_id and user.organization and not user.organization.is_active)


class IsAdmin(BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.is_active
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


class IsManagerOrAdmin(BasePermission):
    ALLOWED = ('manager', 'admin')

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.is_active
            and (request.user.role in self.ALLOWED or request.user.is_superuser)
        )


class IsVolunteer(BasePermission):
    def has_permission(self, request, view):
        return is_verified_active_volunteer(request.user)
