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
CI/CD и серверный deploy пока не настроены.
