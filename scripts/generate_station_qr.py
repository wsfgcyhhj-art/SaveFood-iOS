#!/usr/bin/env python3
"""Generate permanent QR assets and A5 printable sticker for SaveFood smart box stations."""

from __future__ import annotations

import argparse
import os
from pathlib import Path

import qrcode
import qrcode.image.svg
from PIL import Image, ImageDraw, ImageFont

DEFAULT_URL = 'https://82.27.77.11.sslip.io/#box/station_01'
DEFAULT_CODE = 'station_01'


def load_font(font_path: Path, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    if font_path.exists():
        return ImageFont.truetype(str(font_path), size=size)
    for fallback in (
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    ):
        if Path(fallback).exists():
            return ImageFont.truetype(fallback, size=size)
    return ImageFont.load_default()


def build_qr_png(url: str, size_px: int = 1024) -> Image.Image:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_H,
        box_size=24,
        border=4,
    )
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(fill_color='#0F1F17', back_color='#FFFFFF').convert('RGB')
    return img.resize((size_px, size_px), Image.Resampling.NEAREST)


def build_qr_svg(url: str) -> bytes:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_H,
        box_size=12,
        border=4,
    )
    qr.add_data(url)
    qr.make(fit=True)
    svg_img = qr.make_image(image_factory=qrcode.image.svg.SvgPathImage)
    return svg_img.to_string()


def build_a5_sticker(url: str, station_code: str, font_path: Path) -> Image.Image:
    width, height = 1748, 2480  # A5 @ 300 DPI
    canvas = Image.new('RGB', (width, height), '#F5F8F6')
    draw = ImageDraw.Draw(canvas)

    # Top brand header
    draw.rounded_rectangle([(88, 88), (width - 88, 340)], radius=48, fill='#16A34A')
    f_brand = load_font(font_path, 96)
    f_sub = load_font(font_path, 42)
    f_title = load_font(font_path, 58)
    f_body = load_font(font_path, 40)
    f_small = load_font(font_path, 34)

    draw.text((150, 128), 'SaveFood', font=f_brand, fill='#FFFFFF')
    draw.text((150, 244), f'УМНЫЙ ЭКО-БОКС · {station_code}', font=f_sub, fill='#DCFCE7')

    # QR card
    draw.rounded_rectangle([(140, 400), (width - 140, 1520)], radius=56, fill='#FFFFFF', outline='#BBF7D0', width=6)
    qr_img = build_qr_png(url, size_px=960)
    canvas.paste(qr_img, ((width - 960) // 2, 450))
    draw.text((220, 1435), 'Наведите камеру телефона на QR-код', font=f_sub, fill='#15803D')

    # Compartment badges
    draw.rounded_rectangle([(140, 1570), (width // 2 - 20, 1780)], radius=36, fill='#DCFCE7', outline='#16A34A', width=4)
    draw.text((180, 1610), 'Бокс №1', font=f_title, fill='#15803D')
    draw.text((180, 1690), 'Для людей', font=f_body, fill='#0F1F17')

    draw.rounded_rectangle([(width // 2 + 20, 1570), (width - 140, 1780)], radius=36, fill='#FEF3C7', outline='#F59E0B', width=4)
    draw.text((width // 2 + 60, 1610), 'Бокс №2', font=f_title, fill='#B45309')
    draw.text((width // 2 + 60, 1690), 'На переработку', font=f_body, fill='#0F1F17')

    # 3 short steps
    draw.rounded_rectangle([(140, 1830), (width - 140, 2340)], radius=48, fill='#FFFFFF', outline='#E2ECE6', width=4)
    draw.text((190, 1875), 'Как сдать еду за 15 секунд:', font=f_title, fill='#0F1F17')
    draw.text((190, 1975), '1. Отсканируйте QR-код камерой телефона', font=f_body, fill='#0F1F17')
    draw.text((190, 2060), '2. Сфотографируйте продукт — ИИ выберет отсек', font=f_body, fill='#0F1F17')
    draw.text((190, 2145), '3. Положите еду в открывшийся бокс и получите баллы', font=f_body, fill='#0F1F17')
    draw.text((190, 2245), url, font=f_small, fill='#52665A')

    return canvas


def main() -> int:
    parser = argparse.ArgumentParser(description='Generate QR assets for SaveFood smart box.')
    parser.add_argument('--url', default=DEFAULT_URL)
    parser.add_argument('--code', default=DEFAULT_CODE)
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parent.parent
    font_path = repo_root / 'frontend' / 'assets' / 'Manrope.ttf'
    targets = [
        repo_root / 'frontend' / 'public' / 'downloads',
        Path(os.path.expanduser('~/Рабочий стол/savefood-station-qr')),
    ]

    qr_png = build_qr_png(args.url, size_px=1024)
    qr_svg = build_qr_svg(args.url)
    sticker = build_a5_sticker(args.url, args.code, font_path)

    for out_dir in targets:
        out_dir.mkdir(parents=True, exist_ok=True)
        qr_png.save(out_dir / f'{args.code}-qr.png', format='PNG')
        (out_dir / f'{args.code}-qr.svg').write_bytes(qr_svg)
        sticker.save(out_dir / f'{args.code}-sticker.png', format='PNG')
        print(f'Generated assets in {out_dir}')

    return 0


if __name__ == '__main__':
    raise SystemExit(main())
