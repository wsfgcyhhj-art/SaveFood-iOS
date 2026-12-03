# Мост для Умного эко-бокса SaveFood (`arduino_bridge.py`)

Скрипт `scripts/arduino_bridge.py` связывает сервер SaveFood и контроллер Arduino (USB Serial) на ноутбуке стенда для работы как с донорами, так и с пультом волонтёра.

Готовый скетч для Arduino IDE находится в [`hardware/savefood_smart_box/savefood_smart_box.ino`](hardware/savefood_smart_box/savefood_smart_box.ino).

### Распиновка Arduino (кетч `savefood_smart_box.ino`)
| Компонент | Пин Arduino | Назначение |
|---|---|---|
| `SERVO1_PIN` | `D9` | Сервопривод Бокса №1 (Для людей) |
| `SERVO2_PIN` | `D10` | Сервопривод Бокса №2 (Переработка) |
| `LED1_PIN` | `D6` | Светодиод Бокса №1 |
| `LED2_PIN` | `D7` | Светодиод Бокса №2 |
| `TRIG_PIN` | `D4` | Ультразвуковой датчик `HC-SR04` (Trig) |
| `ECHO_PIN` | `D5` | Ультразвуковой датчик `HC-SR04` (Echo) |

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

## 3. Боевой запуск с Arduino (опрос каждые 0.35 сек + автопереподключение USB)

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
| `SMART_BOX_POLL_INTERVAL` | `0.35` | Интервал опроса (сек) |
| `SMART_BOX_DRY_RUN` | `false` | Режим без Serial-порта |

## 5. Протокол команд и телеметрии (Сервер ↔ Arduino)

### Команды донора (`POST /api/v1/boxes/{box_id}/scan/`)
- `'1'` — открыть **Бокс №1 (Для людей)**, ждать пакет по `HC-SR04` до 12 сек, закрыть и отправить `DEPOSITED:1:85`.
- `'2'` — открыть **Бокс №2 (Переработка)**, ждать пакет по `HC-SR04` до 12 сек, закрыть и отправить `DEPOSITED:2:85`.

### Команды волонтёра (`POST /api/v1/boxes/{box_id}/control/`)
Мгновенно исполняются на Arduino и прерывают цикл ожидания донора, если он шёл:
- `'O'` (`open_both`) — открыть сразу оба бокса (№1 и №2) без автозакрытия.
- `'C'` (`close_both` / `close_and_reset`) — закрыть оба бокса. При `close_and_reset` сервер сбрасывает `is_full=false`, `fill_percent=0` и переводит активные заявки станции в `PICKED_UP`.
- `'A'` / `'a'` (`open_1` / `close_1`) — открыть / закрыть Бокс №1.
- `'B'` / `'b'` (`open_2` / `close_2`) — открыть / закрыть Бокс №2.
- `'S'` — запросить статус (`STATUS:B1=OPEN|CLOSED,B2=OPEN|CLOSED`).

## 6. Проверка сценария волонтёра с телефона
1. Откройте `https://82.27.77.11.sslip.io/#box/station_01` (или отсканируйте QR станции).
2. Войдите в аккаунт верифицированного волонтёра (`Войти как волонтёр` — после входа сразу откроется **Пульт волонтёра станции**).
3. Нажмите **«Открыть сразу оба бокса (№1 и №2)»** — оба сервопривода откроются без автозакрытия.
4. Заберите пакеты и нажмите **«Забрал еду — Закрыть оба и сбросить бокс»** — оба бокса закроются, статус обновится на «Свободен (0%)», а заявки перейдут в `PICKED_UP`.
