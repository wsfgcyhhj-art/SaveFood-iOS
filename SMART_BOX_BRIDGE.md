# Мост для Умного эко-бокса SaveFood (`arduino_bridge.py`)

Скрипт `scripts/arduino_bridge.py` связывает сервер SaveFood и контроллер Arduino (USB Serial) на ноутбуке стенда во время демонстрации и работы макета.

Готовый скетч для Arduino IDE находится в [`hardware/savefood_smart_box/savefood_smart_box.ino`](hardware/savefood_smart_box/savefood_smart_box.ino).

### Как команда доходит с сайта до Arduino
`Телефон (/#box/station_01)` → `POST /api/v1/boxes/station_01/scan/` → Gemini Vision (`is_edible: true/false` → `command: "1"` / `"2"`) → `GET /api/v1/boxes/station_01/command/` (`scripts/arduino_bridge.py`) → USB Serial (`'1'` или `'2'`) → Arduino открывает нужный сервопривод и отправляет `DEPOSITED:<box>:85`.

## 1. Установка зависимостей на ноутбук

```bash
pip install requests pyserial
```

## 2. Проверка без подключённого Arduino (`--dry-run`)

```bash
python scripts/arduino_bridge.py \
  --url https://82.27.77.11.sslip.io/api/v1/boxes/station_01/command/ \
  --dry-run
```

Откройте на телефоне экран сканирования `https://82.27.77.11.sslip.io/#box/station_01` и отправьте фото. В терминале появится строка:
`[DRY-RUN -> ARDUINO] Команда "1" (Бокс №1 (Для людей))`.

## 3. Боевой запуск с Arduino

### Windows
```bash
python scripts/arduino_bridge.py --port COM3 --baud 9600 \
  --url https://82.27.77.11.sslip.io/api/v1/boxes/station_01/command/
```

### Linux / macOS
```bash
python scripts/arduino_bridge.py --port /dev/ttyUSB0 --baud 9600 \
  --url https://82.27.77.11.sslip.io/api/v1/boxes/station_01/command/
```

## 4. Переменные окружения (альтернатива флагам CLI)

| Переменная | По умолчанию | Описание |
|---|---|---|
| `ARDUINO_PORT` | `COM3` | Последовательный порт (`COM3`, `/dev/ttyACM0`, `/dev/ttyUSB0`) |
| `ARDUINO_BAUD` | `9600` | Скорость обмена Serial |
| `SMART_BOX_COMMAND_URL` | `https://82.27.77.11.sslip.io/api/v1/boxes/station_01/command/` | URL опроса команд |
| `SMART_BOX_TELEMETRY_URL` | вычисляется из `COMMAND_URL` | URL отправки телеметрии |
| `SMART_BOX_STATION_KEY` | пусто | Опциональный ключ заголовка `X-Station-Key` |
| `SMART_BOX_POLL_INTERVAL` | `0.7` | Интервал опроса (сек) |
| `SMART_BOX_DRY_RUN` | `false` | Режим без Serial-порта |

## 5. Протокол Serial (Arduino ↔ Ноутбук)

- **Сервер → Arduino:** при срабатывании ИИ скрипт отправляет один UTF-8 байт:
  - `'1'` — открыть **Бокс №1 — Для людей** (`edible`)
  - `'2'` — открыть **Бокс №2 — На переработку** (`recycle`)
- **Arduino → Сервер (телеметрия):** скрипт читает строки из Serial и отправляет `POST /api/v1/boxes/{box_id}/telemetry/`. Поддерживаются 2 формата:
  1. Текстовый: `DEPOSITED:1:85` (формат `EVENT[:box_number][:fill_percent]`)
  2. JSON-строка: `{"event":"deposited","box_number":1,"fill_percent":85}`

При `event == "deposited"` последняя активная заявка станции переводится в статус `READY_FOR_PICKUP`, а при `fill_percent >= 80` станция отмечается на карте волонтёров как заполненная (`is_full = true`).
