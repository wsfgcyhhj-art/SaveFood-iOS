# SaveFood Backend

Django 6, PostgreSQL 16, Redis 7, Celery, Gunicorn и Nginx.

## Ветки

- `main` — заморожена под будущий production. Не отправлять коммиты и не вливать MR.
- `dev` — default branch. Прямой push запрещён всем; merge через MR доступен Maintainers.
- `devops` — настройки запуска, создаётся от `dev`. Изменения возвращаются в `dev` через MR.
- `staging` — создаётся от проверенного коммита `devops` для дальнейшей настройки CI/CD.

## Локальный запуск

Нужны Docker и Docker Compose v2. Из каталога репозитория:

```bash
cp .env.example .env
chmod 600 .env
python3 - <<'PY'
from pathlib import Path
import secrets

path = Path(".env")
text = path.read_text()
text = text.replace("SECRET_KEY=your-secret-key-here", "SECRET_KEY=" + secrets.token_urlsafe(48))
text = text.replace("DB_PASSWORD=change-me-before-starting", "DB_PASSWORD=" + secrets.token_hex(24))
path.write_text(text)
PY
docker compose -p savefood up -d --build --wait
```

Выполняйте генерацию секретов только перед первым запуском новой базы.
При обновлении сохраняйте существующий `.env`, особенно `SECRET_KEY` и `DB_PASSWORD`.
Не коммитьте `.env`.

Swagger: <http://localhost:8000/swagger/>. Админка: <http://localhost:8000/admin/>.
Приложение: <http://localhost:8000/>. Фронтенд автоматически собирается в образе Nginx;
отдельный Node-сервер или CORS-прокси для локального запуска не нужен.
Создание администратора:

```bash
docker compose -p savefood exec web python manage.py createsuperuser
```

Nginx слушает только `127.0.0.1:8000`; PostgreSQL, Redis и Gunicorn доступны внутри Docker.
`PRODUCTION=True` выбирает настройки с `DEBUG=False`; это не развёртывание в production.
Для внешнего сервера отдельно нужны домен, TLS и соответствующие
`ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `CORS_ALLOWED_ORIGINS`.

SMTP и Google OAuth требуют собственных параметров в `.env`.
По умолчанию почта выводится в лог Celery, Gemini использует существующий fallback без API-ключа.

## Порядок запуска и данные

Web ждёт готовности PostgreSQL и Redis, применяет сохранённые миграции,
собирает статику и запускает Gunicorn. Celery и Beat стартуют после web.
Миграции не генерируются при запуске контейнеров.

Именованные тома `postgres_data`, `media_data`, `static_data` сохраняются при пересоздании контейнеров.
Web и Celery используют общий том медиа; Nginx читает медиа и статику без права записи.
Файлы по `/media/` доступны публично по URL — это текущее поведение API.
Перед обновлениями делайте резервную копию базы и медиа. `docker compose down -v` удаляет тома и данные.

## Проверка и обновление

```bash
docker compose -p savefood ps
docker compose -p savefood exec web python manage.py check
docker compose -p savefood exec web python manage.py makemigrations --check --dry-run
docker compose -p savefood exec web python manage.py migrate --check
docker compose -p savefood exec nginx nginx -t
docker compose -p savefood exec celery celery -A core inspect ping --timeout 5
curl --fail http://localhost:8000/api/v1/dropoff-points/
docker compose -p savefood logs --tail=100 web celery celery-beat nginx
```

После получения новых коммитов рабочей ветки:

```bash
docker compose -p savefood up -d --build --wait
```

Остановка с сохранением данных: `docker compose -p savefood down`.
Подготовка удалённого стенда с HTTPS описана в [STAGING.md](STAGING.md).

## Demo-данные и питч

Для отдельной тестовой среды добавьте `DEMO_ENABLED=True` в `.env`, затем:

```bash
docker compose -p savefood up -d --build --wait
docker compose -p savefood exec web python manage.py seed_demo
```

Команда идемпотентна: создаёт четыре аккаунта `donor`, `volunteer`, `manager`, `admin`,
организацию, 5 demo-точек Бишкека и пригорода, 3 заявки и 6 наград.
Стартовый баланс нового donor — 500 баллов. Повторный запуск сохраняет балансы,
статусы заявок и отозванный доступ. Названия партнёров в купонах используются для demo;
купоны не действуют на реальной кассе, demo-точки не означают подтверждённый приём еды.

Откройте экран «Войти» и выберите тестовую роль. `POST /api/v1/auth/demo/` с полем `role`
выдаёт JWT без OTP только при включённом `DEMO_ENABLED`; по умолчанию эта возможность выключена.
Пароли demo-аккаунтам не назначаются. Для Django Admin создайте отдельного администратора.
Обычная регистрация доступна только как donor; SMTP по умолчанию заменён выводом письма в лог Celery.

Сценарий питча: в двух отдельных браузерных профилях войдите как donor и volunteer.
Donor загружает фото, заполняет описание и место забора, проверяет ответ ИИ и публикует заявку.
Volunteer выбирает её на карте, принимает, осматривает и подтверждает забор, затем доставку
в профильную точку. Donor видит новые баллы, обменивает их на награду и показывает QR.
Содержимое QR — уникальный серверный токен купона; купленные купоны сохраняются после перезагрузки.

При отсутствии рабочего `GEMINI_API_KEY` или ошибке провайдера интерфейс явно показывает
локальную оценку описания. Работа с настоящим Gemini Vision требует собственного ключа;
сам ключ в Git не добавляется.

## Тесты MVP

```bash
docker compose -p savefood exec web python manage.py test apps.requests --noinput
cd frontend
npm ci
# Нужен установленный Google Chrome (Playwright channel: chrome).
npm run test:e2e
```

Django-тесты проверяют права, начисление баллов, отзыв JWT-доступа, seed, demo-вход,
контракт ИИ и конкурентное списание баллов на PostgreSQL. Браузерные тесты создают тестовые
заявки/волонтёров в локальной demo-базе, проходят три варианта доставки и декодируют QR.
Screenshot и trace при ошибках сохраняются в `frontend/test-results/` (не коммитятся).

В production cookies админки помечаются Secure по умолчанию. Для локального HTTP при необходимости
можно явно задать `SESSION_COOKIE_SECURE=False` и `CSRF_COOKIE_SECURE=False`; на публичном HTTPS-стенде
эти параметры оставлены включёнными. Проверенный стенд: https://82.27.77.11.sslip.io/.


## Nice-to-Have и Roadmap

В дополнение к MVP доступны 6 бейджей с автоматической выдачей, личный прогресс, рейтинг,
Telegram-уведомления с журналом, B2B-кабинет, кабинет фермера, POS API v1 и устанавливаемая PWA.
Новые demo-email: `b2b@demo.savefood.test` и `farmer@demo.savefood.test`. Пароль задаётся
идемпотентным `seed_demo` только при создании этих аккаунтов; существующие пароли и балансы сохраняются.
Новые роли также доступны быстрыми кнопками входа при `DEMO_ENABLED=True`.

- `GET /api/v1/achievements/`, `GET /api/v1/leaderboard/`: бейджи и личный вклад; спасённые кг
  учитываются после забора, переработка — после доставки, купоны — после обмена баллов.
- `GET/PATCH /api/v1/business/profile/`, `POST /api/v1/business/batches/`,
  `GET /api/v1/business/analytics/`: партии 10–100 кг, ежедневное окно забора по Бишкеку, ESG.
  Celery Beat раз в минуту создаёт одно напоминание в день после наступления окна; заведение
  публикует фактические остатки. Расписание не создаёт вымышленных партий без веса/состава.
  ESG-сертификат печатается/сохраняется в PDF из кабинета. CO₂ = спасённые съедобные кг × 2.5;
  коэффициент демонстрационный, сертификат не является независимым аудитом.
- `GET/PATCH /api/v1/farmer/profile/`, `GET /api/v1/farmer/incoming/`,
  `POST /api/v1/farmer/{id}/receive/`: корм КРС/птице, компост, биогаз, лимит на текущий день.
  Только владелец точки подтверждает забранную партию на переработку. Повторная приёмка,
  чужая назначенная точка, закрытая точка, неподдерживаемая фракция и превышение лимита запрещены.
- `POST/DELETE /api/v1/business/pos-key/`: выдача/отзыв POS-ключа. Полный ключ виден один раз,
  база хранит SHA-256. Ротация сразу отзывает предыдущий ключ.
- `POST /api/v1/pos/sync-leftovers/`: заголовок `X-POS-API-Key`, JSON `reference`, `sender_liability_accepted: true` и `items`
  (`name`, `weight_kg`, `expiry_info`, `storage_conditions`, опциональные `description`/`food_kind`).
  Перед новой выгрузкой отправитель подтверждает ответственность за всю партию.
  Один reference с тем же содержимым возвращает созданные ID, другое содержимое — HTTP 409.
  Вся выгрузка атомарна, 1–100 позиций, до 100 кг на позицию. Предварительная классификация
  использует тип/название/описание кассы; итоговый осмотр остаётся за волонтёром. Готовый cURL
  и симуляция реальной выгрузки есть в кабинете; схема — тег `POS & Mobile Integration` в Swagger.
  Это общий REST-контракт для интеграторов iiko/R-Keeper/Poster, без доступа к реальной кассе.

### Telegram

Секреты задаются только через `.env`: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` (без @),
`TELEGRAM_WEBHOOK_SECRET`. Webhook: `https://<DOMAIN>/api/v1/telegram/webhook/`.
Зарегистрируйте его методом Telegram `setWebhook` с `secret_token`, равным секрету окружения,
и `allowed_updates=["message"]`. Сервер проверяет `X-Telegram-Bot-Api-Secret-Token`.
Пользователь нажимает «Подключить Telegram-уведомления», открывает ссылку и нажимает Start
в личном чате: код одноразовый, действует 15 минут. Один чат привязывается к одному аккаунту.

CREATED → активные верифицированные волонтёры, ACCEPTED/PICKED_UP/DELIVERED → отправитель.
Журнал сохраняется в транзакции; Celery отправляет только после commit. Без токена/привязки
запись остаётся `logged`, задача не падает. Beat повторяет зависшие задания; не более 5 попыток.
Ошибки Bot API сохраняются без токена. После сетевого таймаута возможен повтор доставки:
Telegram sendMessage не предоставляет ключ идемпотентности.

### PWA и Mobile API

Manifest `/manifest.webmanifest`, PNG-иконки 192/512 и Apple 180, meta-теги и `/sw.js`
обеспечивают установку через браузер. Без сети открывается безопасный офлайн-экран; создание
заявок/приёмка/баллы требуют сети. API, админка, медиа и персональные ответы не кэшируются.
Будущие мобильные клиенты используют существующий JSON API с Bearer JWT и refresh-token,
а POS-клиенты — отдельный ограниченный API-ключ.


### Фирменный знак

`frontend/public/favicon.svg` — векторный источник знака (чаша, сердце, лист и янтарное семечко).
PNG 32/180/192/512 получены из SVG с мятным фоном и безопасными отступами. Docker публикует
`frontend/public/` в корень сайта; PWA-манифест хранится в этой же папке.
В vanilla JS интерфейсе используется `BrandLogo()` из `frontend/ui.js`;
`BrandLogo({ variant: 'light' })` даёт белый вариант для тёмных поверхностей.


## UX polish

Клиент сжимает фото до 1280 px / JPEG 0.82, показывает реальные ответы Gemini и три фото-пресета.
Процент уверенности не выдумывается: текущий API его не возвращает. Калькулятор считает
52 недели, порцию 400 г, CO₂ ×2.5 и ориентировочные 10 баллов/кг; это сценарная оценка,
не обещание награды. Маршрутная линия — по прямой, время оценено при 15 км/ч; дорожный
маршрут доступен отдельно в 2GIS. Wallet-купон копирует неизменённый серверный токен.
Конфетти учитывает reduced-motion. Фото и их лицензии: frontend/assets/PHOTO-CREDITS.md.


## Проверки безопасности

Тесты с production-переменными запускайте через `python manage.py test --settings=core.settings.test`: тестовый клиент не проходит HTTPS-прокси. В staging включены SSL redirect и HSTS (1 час); для локального HTTP можно явно задать `SECURE_SSL_REDIRECT=False` в локальном .env.
Регистрация с повышенной ролью отклоняется, вход/OTP ограничены по частоте, код имеет не более 5 попыток.
Парольный reset отзывает refresh, смена пароля инвалидирует access JWT. Вход через Google проверяет ID Token и выпускает JWT SaveFood. Укажите Web OAuth Client ID
в `GOOGLE_CLIENT_ID` и добавьте адрес сайта в Authorized JavaScript origins в Google Cloud.
Публичный `GET /api/v1/auth/config/` сообщает браузеру, доступен ли вход. При регистрации через email
или Google сервер сохраняет время принятия документов. Приём в эко-боксе и публикация заявки
требуют подтверждения ответственности отправителя.
В публичных заявках не раскрываются email/телефон/баланс чужих пользователей. Скрытые файлы Nginx не выдаёт.
Публичный demo-вход и общие demo-пароли предназначены только для вымышленных данных; перед реальным production их необходимо отключить.
