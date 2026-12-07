#!/usr/bin/env python3
"""Local Serial <-> SaveFood Smart Box HTTP bridge for Arduino controllers."""

from __future__ import annotations

import argparse
import json
import os
import signal
import sys
import time
from datetime import datetime
from typing import Optional

import requests

try:
    import serial
except ImportError:  # pragma: no cover - optional when --dry-run is used
    serial = None


DEFAULT_COMMAND_URL = 'https://82.27.77.11.sslip.io/api/v1/boxes/station_01/command/'
DEFAULT_POLL_INTERVAL = 0.35
RECONNECT_INTERVAL_SECONDS = 2.0

SUPPORTED_COMMANDS = {
    '1': 'Донор: открыть Бокс №1 (Для людей)',
    '2': 'Донор: открыть Бокс №2 (Переработка)',
    'O': 'Волонтёр: открыть сразу оба бокса (№1 и №2)',
    'C': 'Волонтёр: закрыть оба бокса',
    'A': 'Волонтёр: открыть Бокс №1',
    'a': 'Волонтёр: закрыть Бокс №1',
    'B': 'Волонтёр: открыть Бокс №2',
    'b': 'Волонтёр: закрыть Бокс №2',
    'S': 'Запрос статуса боксов',
}


def log(message: str) -> None:
    ts = datetime.now().strftime('%H:%M:%S.%f')[:-3]
    print(f'[{ts}] {message}', flush=True)


def derive_telemetry_url(command_url: str) -> str:
    if command_url.rstrip('/').endswith('/command'):
        base = command_url.rstrip('/')[:-len('/command')]
        return f'{base}/telemetry/'
    return command_url.rstrip('/') + '/telemetry/'


def parse_serial_event(raw_line: str) -> Optional[dict]:
    line = raw_line.strip()
    if not line:
        return None
    if line.startswith('{'):
        try:
            payload = json.loads(line)
        except json.JSONDecodeError:
            log(f'[WARN] Некорректный JSON от Arduino: {line}')
            return None
        if isinstance(payload, dict) and 'event' in payload:
            return payload
        return None

    parts = line.split(':')
    event_name = parts[0].strip().lower()
    if event_name not in ('deposited', 'heartbeat', 'opened', 'closed'):
        return None

    payload: dict = {'event': event_name}
    if len(parts) >= 2 and parts[1].strip().isdigit():
        box_num = int(parts[1].strip())
        if 1 <= box_num <= 10:
            payload['box_number'] = box_num
    if len(parts) >= 3 and parts[2].strip().isdigit():
        payload['fill_percent'] = max(0, min(100, int(parts[2].strip())))
    return payload


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description='Локальный мост SaveFood: опрос команд эко-бокса и передача в Serial Arduino.',
    )
    parser.add_argument(
        '--port',
        default=os.environ.get('ARDUINO_PORT', 'COM3'),
        help='Serial-порт Arduino (например, COM3, /dev/ttyUSB0, /dev/ttyACM0).',
    )
    parser.add_argument(
        '--baud',
        type=int,
        default=int(os.environ.get('ARDUINO_BAUD', '9600')),
        help='Скорость Serial-порта (по умолчанию 9600).',
    )
    parser.add_argument(
        '--url',
        default=os.environ.get('SMART_BOX_COMMAND_URL', DEFAULT_COMMAND_URL),
        help='URL эндпоинта GET /api/v1/boxes/{box_id}/command/.',
    )
    parser.add_argument(
        '--telemetry-url',
        default=os.environ.get('SMART_BOX_TELEMETRY_URL', ''),
        help='URL эндпоинта POST /api/v1/boxes/{box_id}/telemetry/ (по умолчанию вычисляется из --url).',
    )
    parser.add_argument(
        '--station-key',
        default=os.environ.get('SMART_BOX_STATION_KEY', ''),
        help='Опциональный ключ X-Station-Key для защищённых станций.',
    )
    parser.add_argument(
        '--interval',
        type=float,
        default=float(os.environ.get('SMART_BOX_POLL_INTERVAL', str(DEFAULT_POLL_INTERVAL))),
        help=f'Интервал опроса в секундах (по умолчанию {DEFAULT_POLL_INTERVAL}).',
    )
    parser.add_argument(
        '--dry-run',
        action='store_true',
        default=os.environ.get('SMART_BOX_DRY_RUN', '').lower() in ('1', 'true', 'yes'),
        help='Режим проверки без физического подключения Arduino (печать команд в терминал).',
    )
    return parser


def open_serial_connection(port: str, baud: int):
    if serial is None:
        return None
    ser = serial.Serial(port, baud, timeout=0.05, write_timeout=0.5)
    time.sleep(1.5)  # Allow Arduino auto-reset on Serial open to settle.
    log(f'[SERIAL] Подключено к {port} ({baud} baud)')
    return ser


def send_telemetry(
    session: requests.Session,
    telemetry_url: str,
    headers: dict[str, str],
    payload: dict,
) -> None:
    try:
        resp = session.post(telemetry_url, json=payload, headers=headers, timeout=4)
        if resp.ok:
            data = resp.json()
            log(
                f"[TELEMETRY -> API] HTTP {resp.status_code} event={payload.get('event')} "
                f"fill={data.get('fill_percent')}% is_full={data.get('is_full')} "
                f"req_status={data.get('request_status')}"
            )
        else:
            log(f'[WARN] Telemetry HTTP {resp.status_code}: {resp.text[:200]}')
    except requests.RequestException as exc:
        log(f'[WARN] Ошибка отправки телеметрии: {exc}')


def run_bridge(args: argparse.Namespace) -> int:
    telemetry_url = args.telemetry_url or derive_telemetry_url(args.url)
    headers: dict[str, str] = {}
    if args.station_key:
        headers['X-Station-Key'] = args.station_key

    ser = None
    last_reconnect_at = 0.0
    if not args.dry_run:
        if serial is None:
            log('[ERROR] Пакет pyserial не установлен. Выполните: pip install pyserial')
            return 1
        try:
            ser = open_serial_connection(args.port, args.baud)
        except Exception as exc:
            log(f'[WARN] Порт {args.port} пока недоступен ({exc}). Буду переподключаться...')
            last_reconnect_at = time.monotonic()
    else:
        log(f'[DRY-RUN] Serial отключён (эмуляция порта {args.port} @ {args.baud} baud)')

    log(f'[BRIDGE] Command URL:   {args.url}')
    log(f'[BRIDGE] Telemetry URL: {telemetry_url}')
    log(f'[BRIDGE] Poll interval: {args.interval:.2f}s')

    running = True
    donor_request_id = None
    reset_pending = False

    def stop_handler(_signum, _frame):
        nonlocal running
        running = False

    signal.signal(signal.SIGINT, stop_handler)
    signal.signal(signal.SIGTERM, stop_handler)

    session = requests.Session()
    try:
        while running:
            loop_started = time.monotonic()

            if not args.dry_run and ser is None:
                if loop_started - last_reconnect_at >= RECONNECT_INTERVAL_SECONDS:
                    last_reconnect_at = loop_started
                    try:
                        ser = open_serial_connection(args.port, args.baud)
                    except Exception as exc:
                        log(f'[WARN] Повторное подключение к {args.port} не удалось: {exc}')

            if args.dry_run or ser is not None:
                try:
                    resp = session.get(args.url, headers=headers, timeout=4)
                    if resp.ok:
                        payload = resp.json()
                        cmd = payload.get('command')
                        if cmd in SUPPORTED_COMMANDS:
                            label = SUPPORTED_COMMANDS[cmd]
                            if args.dry_run:
                                log(f'[DRY-RUN -> ARDUINO] Команда "{cmd}" ({label})')
                            else:
                                try:
                                    ser.write(cmd.encode('ascii'))
                                    donor_request_id = payload.get('request_id')
                                    reset_pending = bool(payload.get('reset_confirmation_required'))
                                    log(f'[SERIAL -> ARDUINO] Отправлен байт "{cmd}" ({label})')
                                except serial.SerialException as exc:
                                    log(f'[WARN] Потеряна связь с Serial при записи ({exc}). Переподключение...')
                                    try:
                                        ser.close()
                                    except serial.SerialException:
                                        pass
                                    ser = None
                    else:
                        log(f'[WARN] Poll HTTP {resp.status_code}: {resp.text[:160]}')
                except requests.RequestException as exc:
                    log(f'[WARN] Ошибка опроса сервера: {exc}')

            if ser is not None:
                try:
                    while getattr(ser, 'in_waiting', 0) > 0:
                        raw_line = ser.readline().decode('utf-8', errors='replace')
                        stripped = raw_line.strip()
                        if stripped:
                            log(f'[ARDUINO -> SERIAL] {stripped}')
                        event_payload = parse_serial_event(raw_line)
                        if event_payload:
                            event = event_payload.get('event')
                            if reset_pending and event == 'closed' and stripped.upper() == 'CLOSED:0':
                                event_payload['event'] = 'reset'
                                reset_pending = False
                            if donor_request_id and event in ('opened', 'deposited'):
                                event_payload['request_id'] = donor_request_id
                            send_telemetry(session, telemetry_url, headers, event_payload)
                            if event in ('closed', 'deposited'):
                                donor_request_id = None
                except Exception as exc:
                    log(f'[WARN] Потеряна связь с Serial при чтении ({exc}). Переподключение...')
                    try:
                        ser.close()
                    except Exception:
                        pass
                    ser = None

            elapsed = time.monotonic() - loop_started
            sleep_for = max(0.05, args.interval - elapsed)
            time.sleep(sleep_for)
    finally:
        session.close()
        if ser is not None:
            try:
                ser.close()
            except Exception:
                pass
        log('[BRIDGE] Остановлен.')
    return 0


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    return run_bridge(args)


if __name__ == '__main__':
    sys.exit(main())
