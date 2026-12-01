#!/usr/bin/env python3
"""Generate Android launcher icons and splash screens from frontend/public/icon-512.png."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ICON_SRC = ROOT / 'public' / 'icon-512.png'
RES_DIR = ROOT / 'android' / 'app' / 'src' / 'main' / 'res'

BRAND_GREEN = (22, 163, 74, 255)
SPLASH_BG = (15, 31, 23, 255)

MIPMAPS = {
    'mdpi': (48, 108),
    'hdpi': (72, 162),
    'xhdpi': (96, 216),
    'xxhdpi': (144, 324),
    'xxxhdpi': (192, 432),
}

SPLASH_SIZES = {
    'drawable': (720, 1280),
    'drawable-port-mdpi': (320, 480),
    'drawable-port-hdpi': (480, 800),
    'drawable-port-xhdpi': (720, 1280),
    'drawable-port-xxhdpi': (960, 1600),
    'drawable-port-xxxhdpi': (1280, 1920),
    'drawable-land-mdpi': (480, 320),
    'drawable-land-hdpi': (800, 480),
    'drawable-land-xhdpi': (1280, 720),
    'drawable-land-xxhdpi': (1600, 960),
    'drawable-land-xxxhdpi': (1920, 1280),
}


def make_round(img: Image.Image) -> Image.Image:
    size = img.size[0]
    mask = Image.new('L', (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, size - 1, size - 1), fill=255)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def make_foreground(src: Image.Image, canvas_size: int) -> Image.Image:
    # Adaptive icon safe zone is 66% of the 108dp canvas
    canvas = Image.new('RGBA', (canvas_size, canvas_size), (0, 0, 0, 0))
    inner = int(canvas_size * 0.68)
    icon_img = src.resize((inner, inner), Image.Resampling.LANCZOS)
    offset = (canvas_size - inner) // 2
    canvas.paste(icon_img, (offset, offset), icon_img)
    return canvas


def make_splash(src: Image.Image, width: int, height: int) -> Image.Image:
    canvas = Image.new('RGBA', (width, height), SPLASH_BG)
    icon_dim = max(96, int(min(width, height) * 0.30))
    resized = src.resize((icon_dim, icon_dim), Image.Resampling.LANCZOS)
    # Soft rounded corner mask on splash emblem
    radius = max(16, int(icon_dim * 0.22))
    mask = Image.new('L', (icon_dim, icon_dim), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, icon_dim - 1, icon_dim - 1), radius=radius, fill=255)
    x = (width - icon_dim) // 2
    y = (height - icon_dim) // 2
    canvas.paste(resized, (x, y), mask)
    return canvas.convert('RGB')


def main():
    if not ICON_SRC.exists():
        raise SystemExit(f'Missing source icon: {ICON_SRC}')
    src = Image.open(ICON_SRC).convert('RGBA')

    for density, (icon_px, fg_px) in MIPMAPS.items():
        d = RES_DIR / f'mipmap-{density}'
        d.mkdir(parents=True, exist_ok=True)
        square = src.resize((icon_px, icon_px), Image.Resampling.LANCZOS)
        square.save(d / 'ic_launcher.png', 'PNG')
        make_round(square).save(d / 'ic_launcher_round.png', 'PNG')
        make_foreground(src, fg_px).save(d / 'ic_launcher_foreground.png', 'PNG')

    for folder, (w, h) in SPLASH_SIZES.items():
        d = RES_DIR / folder
        d.mkdir(parents=True, exist_ok=True)
        make_splash(src, w, h).save(d / 'splash.png', 'PNG')

    print(f'Generated Android icons and splash screens from {ICON_SRC.name}')


if __name__ == '__main__':
    main()
