# Staging с HTTPS

## Что требуется от сервера

- IP и SSH-доступ к VPS, Docker и Docker Compose v2.24.4+.
- Свободные TCP-порты 80/443, DNS A (и корректный AAAA, если используется) для домена staging.
- Доступ на чтение приватной GitLab-ветки `staging`.
- `DOMAIN` и `ACME_EMAIL` для автоматического выпуска TLS-сертификата Caddy.
- Секреты `SECRET_KEY`, `DB_PASSWORD` и, для настоящего Vision-анализа, `GEMINI_API_KEY`.

В этом задании удалённый сервер не изменялся. Домен, SSH-адрес и ключ Gemini пока не предоставлены.

## Первый запуск на сервере

Получите ветку `staging` в отдельный каталог. Скопируйте `.env.example` в `.env`,
установите права `600` и сгенерируйте уникальные `SECRET_KEY` и `DB_PASSWORD`, как описано в README.
Добавьте в `.env`:

```dotenv
DOMAIN=staging.example.com
ACME_EMAIL=operator@example.com
PRODUCTION=True
DEBUG=False
ALLOWED_HOSTS=staging.example.com
CSRF_TRUSTED_ORIGINS=https://staging.example.com
CORS_ALLOWED_ORIGINS=https://staging.example.com
FRONTEND_URL=https://staging.example.com
GOOGLE_OAUTH_REDIRECT_URI=https://staging.example.com/api/v1/auth/google/redirect/
DEMO_ENABLED=False
```

Замените домен и email реальными значениями. Для отдельного тестового стенда питча можно явно
включить `DEMO_ENABLED=True` и выполнить `seed_demo`. Это даёт любому посетителю вход во все
четыре тестовые роли, включая admin: такой стенд должен содержать только демонстрационные данные.
Demo-аккаунты не имеют паролей; отключение demo-входа не удаляет аккаунты и не отзывает уже выданные JWT.
Перед использованием стенда с реальными данными деактивируйте эти аккаунты.

```bash
docker compose -p savefood -f docker-compose.yml -f docker-compose.staging.yml config --quiet
docker compose -p savefood -f docker-compose.yml -f docker-compose.staging.yml up -d --build --wait
# Только если DEMO_ENABLED=True:
docker compose -p savefood -f docker-compose.yml -f docker-compose.staging.yml exec web python manage.py seed_demo
```

Caddy публикует 80/443, перенаправляет HTTP на HTTPS и хранит сертификаты в постоянном томе.
Nginx не публикует свой HTTP-порт: он обслуживает интерфейс, `/media/`, `/static/` и проксирует
`/api/`, `/admin/`, `/swagger/`, `/redoc/` в Gunicorn. Внутренний staging-конфиг передаёт Django
признак HTTPS, чтобы ссылки медиа и CSRF работали за TLS-прокси.

Проверки после выдачи сертификата:

```bash
curl --fail https://staging.example.com/
curl --fail https://staging.example.com/swagger/
curl --fail https://staging.example.com/api/v1/stats/summary/
docker compose -p savefood -f docker-compose.yml -f docker-compose.staging.yml logs --tail=100 caddy nginx web
```

Повторите браузерный сценарий из README на домене staging. Не используйте обход проверки TLS.
При обновлении сохраните `.env`, резервную копию PostgreSQL и медиа; не применяйте `down -v`.
Ветки `main` и `dev` не используются для прямой публикации этих изменений.
