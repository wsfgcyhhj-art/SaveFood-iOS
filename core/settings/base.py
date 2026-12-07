from pathlib import Path
from datetime import timedelta
from corsheaders.defaults import default_headers
from decouple import config
from redis.backoff import NoBackoff
from redis.retry import Retry
from core.settings.jazzmin import JAZZMIN_SETTINGS

JAZZMIN_SETTINGS = JAZZMIN_SETTINGS

BASE_DIR = Path(__file__).resolve().parent.parent.parent

SECRET_KEY = config('SECRET_KEY')

SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')

DEBUG = config('DEBUG', default=True, cast=bool)

ALLOWED_HOSTS = config('ALLOWED_HOSTS', default='*').split(',')

INSTALLED_APPS = [
    'jazzmin',
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',

    'apps.base',
    'apps.users',
    'apps.organizations',
    'apps.requests',
    'apps.dropoff_points',
    'apps.rewards',
    'apps.analytics',
    'apps.impact',

    'rest_framework',
    'rest_framework.authtoken',
    'rest_framework_simplejwt',
    'rest_framework_simplejwt.token_blacklist',
    'drf_spectacular',
    'corsheaders',
    'django_filters',
    'django_celery_beat',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'core.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'core.wsgi.application'

AUTH_USER_MODEL = 'users.CustomUser'
LOGIN_REDIRECT_URL = '/admin/'

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'apps.users.authentication.ActiveJWTAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticatedOrReadOnly',
    ],
    'DEFAULT_FILTER_BACKENDS': [
        'django_filters.rest_framework.DjangoFilterBackend',
        'rest_framework.filters.SearchFilter',
        'rest_framework.filters.OrderingFilter',
    ],
    'DEFAULT_PAGINATION_CLASS': 'rest_framework.pagination.PageNumberPagination',
    'PAGE_SIZE': 20,
    'DEFAULT_THROTTLE_RATES': {'auth': '60/min', 'box_scan': '20/min'},
    'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
}

SPECTACULAR_SETTINGS = {
    'TITLE': 'SaveFood API',
    'DESCRIPTION': 'API для платформы перераспределения продуктов питания и переработки SaveFood',
    'VERSION': '1.0.0',
    'SERVE_INCLUDE_SCHEMA': False,
    'COMPONENT_SPLIT_REQUEST': True,
    'SERVE_PERMISSIONS': ['rest_framework.permissions.AllowAny'],
    'SERVE_AUTHENTICATION': [],
    'SECURITY': [{'jwtAuth': []}],
    'APPEND_COMPONENTS': {
        'securitySchemes': {
            'jwtAuth': {
                'type': 'http',
                'scheme': 'bearer',
                'bearerFormat': 'JWT',
                'description': 'JWT access token (получите через POST /api/v1/auth/login/ или /api/v1/auth/demo/).',
            },
            'POSAPIKey': {
                'type': 'apiKey',
                'in': 'header',
                'name': 'X-POS-API-Key',
                'description': 'Ключ POS-интеграции iiko / Poster / R-Keeper.',
            },
        },
    },
    'SWAGGER_UI_SETTINGS': {
        'persistAuthorization': True,
        'displayRequestDuration': True,
        'filter': True,
        'tryItOutEnabled': True,
    },
    'ENUM_NAME_OVERRIDES': {
        'UserRoleEnum': 'apps.users.models.USER_ROLE_CHOICES',
        'PublicRegistrationRoleEnum': 'apps.users.serializers.PUBLIC_REGISTER_ROLE_CHOICES',
        'SuitabilityCategoryEnum': 'apps.requests.models.SuitabilityCategory.choices',
        'RequestCategoryEnum': 'apps.requests.models.REQUEST_CATEGORY_CHOICES',
        'FractionEnum': [
            ('cattle_feed', 'cattle_feed'),
            ('poultry_feed', 'poultry_feed'),
            ('compost', 'compost'),
            ('biogas', 'biogas'),
        ],
    },
}

SIMPLE_JWT = {
    'CHECK_REVOKE_TOKEN': True,
    'ACCESS_TOKEN_LIFETIME': timedelta(minutes=60),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=7),
    'ROTATE_REFRESH_TOKENS': True,
    'BLACKLIST_AFTER_ROTATION': True,
    'AUTH_HEADER_TYPES': ('Bearer',),
}

GOOGLE_CLIENT_ID = config('GOOGLE_CLIENT_ID', default='').strip()
GOOGLE_OAUTH_CLIENT_ID = config('GOOGLE_OAUTH_CLIENT_ID', default='')
GOOGLE_OAUTH_CLIENT_SECRET = config('GOOGLE_OAUTH_CLIENT_SECRET', default='')
GOOGLE_OAUTH_REDIRECT_URI = config('GOOGLE_OAUTH_REDIRECT_URI', default='')
FRONTEND_URL = config('FRONTEND_URL', default='http://localhost:5173').rstrip('/')

GEMINI_API_KEY = config('GEMINI_API_KEY', default='')
GEMINI_API_KEYS = config('GEMINI_API_KEYS', default='')
GEMINI_MODEL = config('GEMINI_MODEL', default='gemini-3.1-flash-lite')
GEMINI_FALLBACK_MODELS = config('GEMINI_FALLBACK_MODELS', default='gemini-3.5-flash-lite,gemini-3.1-flash-lite')

DEMO_ENABLED = config('DEMO_ENABLED', default=False, cast=bool)
QA_MODE = config('SAVEFOOD_QA_MODE', default=False, cast=bool)
LIABILITY_VERSION = config('LIABILITY_VERSION', default=1, cast=int)
REQUIRE_EMAIL_VERIFICATION = config('REQUIRE_EMAIL_VERIFICATION', default=False, cast=bool)

PHOTO_RETENTION_DAYS = config('PHOTO_RETENTION_DAYS', default=7, cast=int)

CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in config(
        'CORS_ALLOWED_ORIGINS',
        default='http://localhost:3000,http://localhost:5173,http://127.0.0.1:5173',
    ).split(',')
    if origin.strip()
]
CSRF_TRUSTED_ORIGINS = [
    origin.strip()
    for origin in config(
        'CSRF_TRUSTED_ORIGINS',
        default='http://localhost,http://localhost:8000,http://localhost:3000,http://localhost:5173,http://127.0.0.1:5173',
    ).split(',')
    if origin.strip()
]
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_HEADERS = list(dict.fromkeys([
    *default_headers,
    'authorization',
    'content-type',
    'x-pos-api-key',
    'x-station-key',
]))

LANGUAGE_CODE = 'ru'
TIME_ZONE = 'Asia/Bishkek'
USE_I18N = True
USE_TZ = True

STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'static'

MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

EMAIL_BACKEND = config('EMAIL_BACKEND', default='django.core.mail.backends.smtp.EmailBackend')
EMAIL_HOST = config('EMAIL_HOST', default='smtp.gmail.com')
EMAIL_PORT = config('EMAIL_PORT', default=587, cast=int)
EMAIL_USE_TLS = True
EMAIL_USE_SSL = False
EMAIL_HOST_USER = config('EMAIL_HOST_USER', default='')
EMAIL_HOST_PASSWORD = config('EMAIL_HOST_PASSWORD', default='')

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'handlers': {
        'savefood_console': {'class': 'logging.StreamHandler'},
    },
    'loggers': {
        'apps.dropoff_points.smart_box': {
            'handlers': ['savefood_console'], 'level': 'INFO', 'propagate': False,
        },
        'apps.requests.ai_service': {
            'handlers': ['savefood_console'], 'level': 'WARNING', 'propagate': False,
        },
    },
}

CELERY_BROKER_URL = config('CELERY_BROKER_URL', default='redis://redis:6379/0')
CELERY_RESULT_BACKEND = CELERY_BROKER_URL
CELERY_ACCEPT_CONTENT = ['json']
CELERY_TASK_SERIALIZER = 'json'
CELERY_RESULT_SERIALIZER = 'json'
CELERY_TIMEZONE = TIME_ZONE

REDIS_URL = config('REDIS_URL', default=config('REDIS_CACHE_URL', default='redis://redis:6379/1'))
SMART_BOX_FULL_THRESHOLD_PERCENT = config('SMART_BOX_FULL_THRESHOLD_PERCENT', default=80, cast=int)
SMART_BOX_TELEMETRY_TTL = config('SMART_BOX_TELEMETRY_TTL', default=30, cast=int)
SMART_BOX_DEPOSIT_WINDOW = config('SMART_BOX_DEPOSIT_WINDOW', default=90, cast=int)
SMART_BOX_STATION_KEY = config('SMART_BOX_STATION_KEY', default='')

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": config('REDIS_CACHE_URL', default='redis://redis:6379/1'),
    },
    "ai_vision": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": config('REDIS_CACHE_URL', default='redis://redis:6379/1'),
        "OPTIONS": {
            "socket_connect_timeout": 0.05,
            "socket_timeout": 0.05,
            "retry": Retry(NoBackoff(), 0),
        },
    },
}

STORAGES = {
    "default": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
    },
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedStaticFilesStorage",
    },
}

PRODUCTION = config('PRODUCTION', default=False, cast=bool)
if PRODUCTION:
    from .prod import *
else:
    from .local import *

TELEGRAM_BOT_TOKEN = config('TELEGRAM_BOT_TOKEN', default='')
TELEGRAM_BOT_USERNAME = config('TELEGRAM_BOT_USERNAME', default='')
TELEGRAM_WEBHOOK_SECRET = config('TELEGRAM_WEBHOOK_SECRET', default='')
