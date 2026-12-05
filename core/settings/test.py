from .base import *

# Unit API clients do not traverse the HTTPS reverse proxy.
SECURE_SSL_REDIRECT = False
CACHES = {
    alias: {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': alias}
    for alias in ('default', 'ai_vision')
}
