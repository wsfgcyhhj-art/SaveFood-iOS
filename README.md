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
