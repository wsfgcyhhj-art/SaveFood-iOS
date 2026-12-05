import secrets
from urllib.parse import urlencode

import requests
from django.contrib.auth import get_user_model
from django.conf import settings
from django.core.cache import cache
from django.shortcuts import redirect
from rest_framework import status, viewsets, serializers
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework.decorators import action
from rest_framework.views import APIView
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.exceptions import APIException, PermissionDenied
from rest_framework.parsers import JSONParser
from rest_framework_simplejwt.tokens import RefreshToken
from drf_spectacular.utils import extend_schema, inline_serializer

from .google_auth import resolve_google_user, verified_claims
from .tasks import send_otp_email_task
from .serializers import (
    RegisterSerializer,
    LoginSerializer,
    UserProfileSerializer,
    UserAdminSerializer,
    ChangePasswordSerializer,
    SendOTPSerializer,
    GoogleRedirectSerializer,
    AuthConfigSerializer,
    GoogleSignInSerializer,
    GoogleSignInResponseSerializer,
    VerifyEmailSerializer,
    ForgotPasswordSerializer,
    ResetPasswordSerializer,
    UserShortInfoSerializer,
    DemoLoginSerializer,
    EmptySerializer,
)
from .permissions import IsAdmin

User = get_user_model()


@extend_schema(tags=['Auth'])
class AuthViewSet(viewsets.GenericViewSet):
    permission_classes = [AllowAny]
    serializer_class = EmptySerializer
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'

    def get_serializer_class(self):
        if self.action == 'demo':
            return DemoLoginSerializer
        if self.action == 'register':
            return RegisterSerializer
        elif self.action == 'login':
            return LoginSerializer
        elif self.action == 'verify_email':
            return VerifyEmailSerializer
        elif self.action == 'forgot_password':
            return ForgotPasswordSerializer
        elif self.action == 'reset_password':
            return ResetPasswordSerializer
        return super().get_serializer_class()

    @extend_schema(responses={200: AuthConfigSerializer})
    @action(detail=False, methods=['get'], authentication_classes=[], throttle_classes=[])
    def config(self, request):
        client_id = settings.GOOGLE_CLIENT_ID or ''
        return Response({'google_client_id': client_id, 'google_auth_enabled': bool(client_id)})

    @action(detail=False, methods=['post'])
    def register(self, request):
        s = self.get_serializer(data=request.data)
        s.is_valid(raise_exception=True)
        user = s.save()

        if getattr(settings, 'REQUIRE_EMAIL_VERIFICATION', False):
            otp_code = str(secrets.randbelow(900000) + 100000)
            cache.set(f'otp:{user.email}', otp_code, timeout=900)
            cache.delete(f'otp_attempts:{user.email}')
            send_otp_email_task.delay(user.email, otp_code)

            response_data = {
                'detail': 'Регистрация прошла успешно. Проверьте email для подтверждения.',
                'requires_email_verification': True,
            }
            if settings.DEBUG:
                response_data['debug_code'] = otp_code
            return Response(response_data, status=status.HTTP_201_CREATED)

        tokens = RefreshToken.for_user(user)
        return Response(
            {
                'detail': 'Регистрация завершена.',
                'requires_email_verification': False,
                'access': str(tokens.access_token),
                'refresh': str(tokens),
                'user_id': user.id,
                'role': user.role,
                'full_name': user.full_name,
                'points_balance': user.points_balance,
                'organization_id': user.organization_id,
            },
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        responses={200: inline_serializer(name='AuthLoginResponse', fields={
            'access': serializers.CharField(),
            'refresh': serializers.CharField(),
            'user_id': serializers.IntegerField(),
            'role': serializers.CharField(),
            'full_name': serializers.CharField(),
        })},
    )
    @action(detail=False, methods=['post'])
    def login(self, request):
        s = self.get_serializer(data=request.data)
        s.is_valid(raise_exception=True)
        return Response(s.validated_data)

    @extend_schema(
        methods=['GET'],
        responses={200: inline_serializer(name='DemoStatusResponse', fields={'enabled': serializers.BooleanField()})},
    )
    @extend_schema(
        methods=['POST'],
        request=DemoLoginSerializer,
        responses={200: inline_serializer(name='DemoLoginResponse', fields={
            'access': serializers.CharField(),
            'refresh': serializers.CharField(),
            'role': serializers.CharField(),
        })},
    )
    @action(detail=False, methods=['get', 'post'], authentication_classes=[])
    def demo(self, request):
        if request.method == 'GET':
            return Response({'enabled': settings.DEMO_ENABLED})
        if not settings.DEMO_ENABLED:
            raise PermissionDenied('Demo-вход отключён.')
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        role = serializer.validated_data['role']
        user = User.objects.filter(email=f"{'b2b' if role == 'business' else role}@demo.savefood.test", role=role).first()
        if not user or not user.is_active or (role == 'volunteer' and not user.is_verified):
            raise PermissionDenied('Demo-аккаунт недоступен. Запустите seed_demo или проверьте доступ.')
        tokens = RefreshToken.for_user(user)
        return Response({'access': str(tokens.access_token), 'refresh': str(tokens), 'role': user.role})

    @extend_schema(
        request=inline_serializer(name='AuthLogoutRequest', fields={'refresh': serializers.CharField()}),
        responses={200: inline_serializer(name='AuthDetailResponse', fields={'detail': serializers.CharField()})},
    )
    @action(detail=False, methods=['post'], permission_classes=[IsAuthenticated])
    def logout(self, request):
        try:
            refresh = request.data['refresh']
            token = RefreshToken(refresh)
            token.blacklist()
            return Response({'detail': 'Выход выполнен'})
        except Exception:
            return Response({'detail': 'Неверный токен'}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['post'], url_path='verify-email')
    def verify_email(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        email = serializer.validated_data['email']
        code = serializer.validated_data['code']

        cache.add(f'otp_attempts:{email}', 0, timeout=900)
        if cache.incr(f'otp_attempts:{email}') > 5:
            cache.delete(f'otp:{email}')
            return Response({'detail': 'Лимит попыток. Запросите новый код.'}, status=400)

        cached_code = cache.get(f'otp:{email}')
        if not cached_code:
            return Response({'detail': 'Неверный или истёкший код'}, status=status.HTTP_400_BAD_REQUEST)

        if str(cached_code) != str(code):
            return Response({'detail': 'Неверный или истёкший код'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            user = User.objects.get(email=email)
            user.is_email_verified = True
            user.save(update_fields=['is_email_verified'])
            cache.delete(f'otp:{email}')
            return Response({'detail': 'Email подтверждён'})
        except User.DoesNotExist:
            return Response({'detail': 'Пользователь не найден'}, status=status.HTTP_404_NOT_FOUND)

    @action(detail=False, methods=['post'], url_path='forgot-password')
    def forgot_password(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        email = serializer.validated_data['email']
        otp_code = str(secrets.randbelow(900000) + 100000)

        if User.objects.filter(email=email, is_active=True).exists():
            cache.set(f'otp_reset:{email}', otp_code, timeout=900)
            cache.delete(f'otp_reset_attempts:{email}')
            send_otp_email_task.delay(email, otp_code, is_reset=True)

        response_data = {'detail': 'Если аккаунт существует, код отправлен на email.'}
        if settings.DEBUG:
            response_data['debug_code'] = otp_code

        return Response(response_data, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'], url_path='reset-password')
    def reset_password(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        email = serializer.validated_data['email']
        code = serializer.validated_data['code']
        new_password = serializer.validated_data['new_password']

        cache.add(f'otp_reset_attempts:{email}', 0, timeout=900)
        if cache.incr(f'otp_reset_attempts:{email}') > 5:
            cache.delete(f'otp_reset:{email}')
            return Response({'detail': 'Лимит попыток. Запросите новый код.'}, status=400)

        cached_code = cache.get(f'otp_reset:{email}')
        if not cached_code:
            return Response({'detail': 'Неверный или истёкший код'}, status=status.HTTP_400_BAD_REQUEST)

        if str(cached_code) != str(code):
            return Response({'detail': 'Неверный или истёкший код'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            user = User.objects.get(email=email)
            user.set_password(new_password)
            user.save(update_fields=['password'])
            from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken
            for token in OutstandingToken.objects.filter(user=user):
                BlacklistedToken.objects.get_or_create(token=token)
            cache.delete(f'otp_reset:{email}')
            return Response({'detail': 'Пароль успешно изменён'})
        except User.DoesNotExist:
            return Response({'detail': 'Пользователь не найден'}, status=status.HTTP_404_NOT_FOUND)


@extend_schema(tags=['Users'])
class UserProfileViewSet(viewsets.GenericViewSet):
    permission_classes = [IsAuthenticated]

    def get_serializer_class(self):
        if self.action == 'change_password':
            return ChangePasswordSerializer
        if self.action == 'me_info':
            return UserShortInfoSerializer
        return UserProfileSerializer

    def get_object(self):
        return self.request.user

    @action(detail=False, methods=['get', 'put', 'patch'], url_path='me')
    def me(self, request, *args, **kwargs):
        if request.method == 'GET':
            serializer = self.get_serializer(self.get_object())
            return Response(serializer.data)
        partial = request.method == 'PATCH'
        serializer = self.get_serializer(self.get_object(), data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    @action(detail=False, methods=['get'], url_path='me/info')
    def me_info(self, request, *args, **kwargs):
        serializer = UserShortInfoSerializer(request.user)
        return Response(serializer.data)

    @action(detail=False, methods=['post'], url_path='me/change-password')
    def change_password(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response({'detail': 'Пароль изменён'})


@extend_schema(tags=['Admin Users'])
class AdminUserViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdmin]
    serializer_class = UserAdminSerializer
    queryset = User.objects.select_related('organization').all().order_by('-date_joined')


@extend_schema(tags=['Auth'])
class SendOTPView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'
    permission_classes = [AllowAny]
    serializer_class = SendOTPSerializer

    @extend_schema(request=SendOTPSerializer)
    def post(self, request):
        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)

        email = serializer.validated_data['email']
        otp_code = str(secrets.randbelow(900000) + 100000)

        if User.objects.filter(email=email, is_email_verified=False, is_active=True).exists():
            cache.set(f'otp:{email}', otp_code, timeout=900)
            cache.delete(f'otp_attempts:{email}')
            send_otp_email_task.delay(email, otp_code)

        response_data = {'detail': f'Код подтверждения отправлен на {email}'}
        if settings.DEBUG:
            response_data['debug_code'] = otp_code

        return Response(response_data, status=status.HTTP_200_OK)


@extend_schema(tags=['Auth'])
class GoogleAuthView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'
    permission_classes = [AllowAny]
    serializer_class = GoogleRedirectSerializer

    parser_classes = [JSONParser]

    @extend_schema(request=GoogleSignInSerializer, responses={200: GoogleSignInResponseSerializer})
    def post(self, request):
        if not settings.GOOGLE_CLIENT_ID:
            raise serializers.ValidationError({'detail': 'Вход через Google пока недоступен.'})
        serializer = GoogleSignInSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        claims = verified_claims(data['credential'], settings.GOOGLE_CLIENT_ID)
        user, created = resolve_google_user(claims, data['role'], data['terms_accepted'])
        refresh = RefreshToken.for_user(user)
        return Response({
            'access': str(refresh.access_token),
            'refresh': str(refresh),
            'user': UserProfileSerializer(user, context={'request': request}).data,
            'is_new_user': created,
        })

    @extend_schema(responses={200: GoogleRedirectSerializer})
    def get(self, request):
        redirect_uri = request.build_absolute_uri('/api/v1/auth/google/redirect/')
        state = secrets.token_urlsafe(32)
        request.session['google_oauth_state'] = state
        params = {
            'state': state,
            'client_id': settings.GOOGLE_OAUTH_CLIENT_ID,
            'redirect_uri': redirect_uri,
            'response_type': 'code',
            'scope': 'openid email profile',
            'access_type': 'online',
            'prompt': 'select_account',
        }
        url = f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}"

        if 'application/json' in request.headers.get('Accept', ''):
            return Response({'authorization_url': url})
        return redirect(url)


class GoogleLoginView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'
    permission_classes = [AllowAny]

    @extend_schema(exclude=True)
    def get(self, request):
        frontend_login = f"{settings.FRONTEND_URL}/#auth"

        expected_state = request.session.pop('google_oauth_state', '')
        supplied_state = request.query_params.get('state', '')
        if not expected_state or not secrets.compare_digest(expected_state, supplied_state):
            return redirect(frontend_login)
        code = request.query_params.get('code')
        if not code:
            return redirect(frontend_login)

        redirect_uri = request.build_absolute_uri('/api/v1/auth/google/redirect/')

        try:
            token_response = requests.post(
                'https://oauth2.googleapis.com/token',
                data={
                    'code': code,
                    'client_id': settings.GOOGLE_OAUTH_CLIENT_ID,
                    'client_secret': settings.GOOGLE_OAUTH_CLIENT_SECRET,
                    'redirect_uri': redirect_uri,
                    'grant_type': 'authorization_code',
                },
                timeout=10,
            )
            token_response.raise_for_status()
            credential = token_response.json().get('id_token')
            if not credential:
                return redirect(frontend_login)
            claims = verified_claims(credential, settings.GOOGLE_OAUTH_CLIENT_ID)
            user, _ = resolve_google_user(claims)
        except (requests.RequestException, ValueError, APIException):
            return redirect(frontend_login)

        refresh = RefreshToken.for_user(user)
        return redirect(
            f"{settings.FRONTEND_URL}/auth/google/callback"
            f"#access={refresh.access_token}&refresh={refresh}"
        )
