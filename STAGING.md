# Staging с HTTPS

## Что требуется от сервера

- IP и SSH-доступ к VPS, Docker и Docker Compose v2.24.4+.
- Свободные TCP-порты 80/443, DNS A (и корректный AAAA, если используется) для домена staging.
- Доступ на чтение приватной GitLab-ветки `staging`.
- `DOMAIN` и `ACME_EMAIL` для автоматического выпуска TLS-сертификата Caddy.
- Секреты `SECRET_KEY`, `DB_PASSWORD` и, для настоящего Vision-анализа, `GEMINI_API_KEY`.

## Проверенный стенд

Развёрнут 1 декабря 2026: https://82.27.77.11.sslip.io/.
Сервер `82.27.77.11`, каталог `/opt/SaveFood`, рабочая ветка `staging`, Compose-проект `savefood`.
Сертификат Let's Encrypt проверен с обычной TLS-валидацией; HTTP перенаправляется на HTTPS.
SSH-вход по существующему локальному публичному ключу настроен. Отпечаток сервера сверен
через консоль провайдера перед обновлением `known_hosts`.

На сервере не было старого проекта и Docker. Установлен официальный Docker Engine/Compose,
для VPS с ~800 МБ RAM добавлен постоянный swap 2 ГБ. Секреты находятся в `.env` с правами 600,
пароли для питча — в `/root/pitch-access.json` с правами 600; в Git они не попадают.
Код передан из проверенной локальной Git-копии staging вместе с историей: GitLab MCP доступен,
но HTTPS Git на сервере пока не авторизован. Для самостоятельного `git fetch/pull` нужен
отдельный read-only доступ к приватному репозиторию.

Фактический `GEMINI_MODEL=gemini-3.1-flash-lite`: живое фото распознано, API приложения вернул
`source=gemini`. `gemini-2.5-flash` для предоставленного локального ключа отклонена Google (404),
а 3.5 и 3.8 отвечали 503. Подмена живой проверки локальным fallback не использовалась.
Все четыре demo-роли доступны быстрыми кнопками входа и по паролю; отдельная учётная запись
для админки создана, вход проверен в браузере. Cookies sessionid и csrftoken помечены Secure. Demo-вход намеренно включён только для демонстрационного стенда.

Публичный браузерный E2E: фото → анализ Gemini → создание заявки → принятие волонтёром →
забор → доставка → начисление баллов (500→610) → покупка и декодирование QR.
Leaflet/OpenStreetMap, HTTPS-медиа и статика проверены; Mixed Content и ошибок JavaScript нет.

## Повторное обновление

Сохраните существующий `.env`, PostgreSQL/media/caddy-тома и пароли. Не генерируйте заново
`SECRET_KEY` или `DB_PASSWORD` для уже работающей базы. После получения новой staging-версии
выполните приведённый ниже `up -d --build --wait`; миграции и статика обрабатываются при запуске web.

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


## Roadmap на живом стенде

Добавлены business/farmer, 6 бейджей, рейтинг, B2B/ESG, фермерская приёмка, POS и PWA.
MR !5 перенёс реализацию из devops в staging. Перед миграциями сделана резервная копия
в /root/savefood-backup-before-roadmap (database.sql, media.tar.gz, source.tar.gz с .env).
Проверено сохранение прежних балансов и паролей. Новые миграции только добавляют таблицы/поля
и расширяют варианты ролей. Данные PostgreSQL/media/caddy не удаляются.

Telegram @savefoods_bot настроен в .env; секреты в Git отсутствуют. Зарегистрирован
HTTPS webhook /api/v1/telegram/webhook/ с secret_token. Проверены getMe/getWebhookInfo,
ответ 403 без секрета и 200 с секретом; pending updates на момент настройки — 0.
Для фактических уведомлений пользователь связывает свой аккаунт через кнопку и Start.
Без привязки журнал работает; новый токен сам по себе не даёт боту право писать пользователю.

Локально прошли 21 Django-тест и 6 браузерных тестов. Публично прошли 3 Roadmap-сценария
(B2B/POS/ESG/бейджи/Telegram, настройки и приёмка фермера, PWA/offline), а также старый MVP
с реальным Gemini Vision, фото, картой, начислением баллов и декодированием QR.
Повторный live MVP: source=gemini, 460→570 баллов до обмена на купон, ошибок JS/Mixed Content — 0.
Документация POS в Swagger имеет отдельную схему X-POS-API-Key и тег POS & Mobile Integration.
