from .base import *

# Unit API clients do not traverse the HTTPS reverse proxy.
SECURE_SSL_REDIRECT = False
CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}}
