#!/usr/bin/env python3
"""Generate iOS AppIcon (1024x1024 opaque RGB) and Splash images (2732x2732) from frontend/public/icon-512.png."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ICON_SRC = ROOT / 'public' / 'icon-512.png'
ASSETS_DIR = ROOT / 'ios' / 'App' / 'App' / 'Assets.xcassets'
APPICON_DIR = ASSETS_DIR / 'AppIcon.appiconset'
SPLASH_DIR = ASSETS_DIR / 'Splash.imageset'

BRAND_GREEN = (22, 163, 74)
SPLASH_BG = (15, 31, 23)


def make_app_icon(src: Image.Image) -> Image.Image:
    # Apple requires opaque RGB PNG (no alpha channel) for 1024x1024 AppIcon
    canvas = Image.new('RGBA', (1024, 1024), (*BRAND_GREEN, 255))
    resized = src.resize((1024, 1024), Image.Resampling.LANCZOS)
    canvas.alpha_composite(resized)
    return canvas.convert('RGB')


def make_splash(src: Image.Image, size: int = 2732) -> Image.Image:
    canvas = Image.new('RGBA', (size, size), (*SPLASH_BG, 255))
    icon_dim = int(size * 0.24)
    resized = src.resize((icon_dim, icon_dim), Image.Resampling.LANCZOS)
    radius = int(icon_dim * 0.22)
    mask = Image.new('L', (icon_dim, icon_dim), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, icon_dim - 1, icon_dim - 1), radius=radius, fill=255)
    offset = (size - icon_dim) // 2
    canvas.paste(resized, (offset, offset), mask)
    return canvas.convert('RGB')


def main():
    if not ICON_SRC.exists():
        raise SystemExit(f'Missing source icon: {ICON_SRC}')
    src = Image.open(ICON_SRC).convert('RGBA')

    APPICON_DIR.mkdir(parents=True, exist_ok=True)
    make_app_icon(src).save(APPICON_DIR / 'AppIcon-512@2x.png', 'PNG', optimize=True)

    SPLASH_DIR.mkdir(parents=True, exist_ok=True)
    splash = make_splash(src, 2732)
    for filename in ('splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png'):
        splash.save(SPLASH_DIR / filename, 'PNG', optimize=True)

    print(f'Generated iOS AppIcon (1024x1024 RGB) and Splash (2732x2732) from {ICON_SRC.name}')


if __name__ == '__main__':
    main()
