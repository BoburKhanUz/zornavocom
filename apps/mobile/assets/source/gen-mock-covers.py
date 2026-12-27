#!/usr/bin/env python3
"""
Mock rejimi uchun abstrakt muqovalar (faqat mock/demo — ishlab chiqarish kodida ishlatilmaydi).

Hammasi protsedurali: qatlamli gradientlar, yumshoq dog'lar, to'lqinlar, geometrik shakllar va don (grain).
Matn, foto, yuz yoki uchinchi tomon materiallari yo'q — mualliflik huquqi muammosi yo'q. Natija deterministik
(har muqova o'z `seed`i bilan), qayta yaratish:

    python3 apps/mobile/assets/source/gen-mock-covers.py

Chiqish:
  apps/mobile/assets/mock-covers/cNN.jpg   (mobil mock server, ilovaga qo'shiladi)
  apps/web/public/mock-covers/cNN.jpg      (web mock katalog)
  apps/mobile/src/api/mock/coverPalette.ts — asosiy ranglar (mobil pleyer foni uchun)
"""
from __future__ import annotations

import io
import math
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

COUNT = 40
SIZE = 600
MAX_BYTES = 60 * 1024
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..'))
OUT_DIRS = [os.path.join(ROOT, 'apps/mobile/assets/mock-covers'), os.path.join(ROOT, 'apps/web/public/mock-covers')]

# Uyg'un palitralar: [fon (to'q), asosiy, ikkinchi, urg'u]. "Kayfiyat osmoni" ruhida — tun, shafaq, oltin, okean.
PALETTES = [
    ['#0b1026', '#3b2f8f', '#e0567a', '#ffc861'],  # shafaq
    ['#06141b', '#0e5e6f', '#3fb8af', '#f4e8c1'],  # okean
    ['#140b05', '#8a3b12', '#e8892b', '#facc15'],  # oltin kuz
    ['#0d0221', '#541388', '#f8289c', '#2de2e6'],  # neon tun
    ['#0a0f0d', '#1f4d3a', '#7fb069', '#e6aa68'],  # bog'
    ['#111111', '#3a3a52', '#b8b8d1', '#f2c14e'],  # kumush-oltin
    ['#1a0710', '#7a1e48', '#ef6f6c', '#fcd5ce'],  # anor
    ['#04121f', '#14427a', '#5fa8d3', '#cae9ff'],  # muzlik
    ['#160f29', '#246a73', '#368f8b', '#f3dfc1'],  # firuza
    ['#200a05', '#6b2d1a', '#c2683a', '#ffd6a5'],  # terrakota
    ['#0c0c1e', '#2a1b5e', '#9d4edd', '#ffb3c6'],  # binafsha
    ['#0b1a0f', '#2d6a4f', '#95d5b2', '#fefae0'],  # yalpiz
    ['#1b1b1b', '#5c3c92', '#e5989b', '#ffd166'],  # pastel tun
    ['#020617', '#1e3a8a', '#f97316', '#fde68a'],  # quyosh botishi
]


def hex_rgb(h: str) -> np.ndarray:
    h = h.lstrip('#')
    return np.array([int(h[i : i + 2], 16) for i in (0, 2, 4)], dtype=np.float32)


def grid():
    y, x = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32) / SIZE
    return x, y


def lerp(a, b, t):
    return a + (b - a) * t


def blob(img, x, y, cx, cy, r, color, alpha):
    d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2) / r
    m = np.clip(np.exp(-(d**2) * 2.2) * alpha, 0, 1)[..., None]
    return img * (1 - m) + color * m


def style_mesh(rng, pal, x, y):
    base = hex_rgb(pal[0])
    img = np.broadcast_to(base, (SIZE, SIZE, 3)).astype(np.float32).copy()
    # Diagonal fon gradienti
    t = np.clip((x * rng.uniform(0.3, 1) + y * rng.uniform(0.3, 1)) / 1.6, 0, 1)[..., None]
    img = lerp(img, hex_rgb(pal[1]) * 0.55, t)
    for j in range(rng.integers(4, 7)):
        c = hex_rgb(pal[1 + j % 3]) * 1.08
        img = blob(img, x, y, rng.uniform(0, 1), rng.uniform(0, 1), rng.uniform(0.22, 0.45), c, rng.uniform(0.75, 1))
    # Aniq element: ingichka yarim yoy (faqat tumanli dog'lar bo'lib qolmasin)
    cx, cy, r = rng.uniform(0.3, 0.7), rng.uniform(0.3, 0.7), rng.uniform(0.18, 0.32)
    d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2)
    arc = np.clip(1 - np.abs(d - r) / 0.007, 0, 1) * (np.sin(np.arctan2(y - cy, x - cx) + rng.uniform(0, 6)) > -0.2)
    m = (arc * 0.85)[..., None]
    return img * (1 - m) + hex_rgb(pal[3]) * m


def style_sun(rng, pal, x, y):
    img = lerp(hex_rgb(pal[0]), hex_rgb(pal[1]), np.clip(y * 1.1, 0, 1)[..., None])
    cx, cy = rng.uniform(0.3, 0.7), rng.uniform(0.3, 0.55)
    r = rng.uniform(0.18, 0.3)
    d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2)
    # Nur halo
    img = blob(img, x, y, cx, cy, r * 2.6, hex_rgb(pal[2]), 0.55)
    # Quyosh diski, chiziqli kesimlar bilan
    disc = (d < r).astype(np.float32)
    stripes = ((np.floor((y - cy + r) / (r / 4.5)) % 2) == 0) | (y < cy)
    m = (disc * stripes)[..., None]
    sun = lerp(hex_rgb(pal[3]), hex_rgb(pal[2]), np.clip((y - (cy - r)) / (2 * r), 0, 1)[..., None])
    img = img * (1 - m) + sun * m
    # Ufq: pastki to'lqinlar
    for i in range(3):
        h = 0.68 + i * 0.09 + 0.02 * np.sin(x * math.pi * rng.uniform(2, 5) + rng.uniform(0, 6))
        mm = (y > h).astype(np.float32)[..., None]
        c = lerp(hex_rgb(pal[1]), hex_rgb(pal[0]), 0.35 + i * 0.25)
        img = img * (1 - mm) + c * mm
    return img


def style_waves(rng, pal, x, y):
    img = lerp(hex_rgb(pal[0]), hex_rgb(pal[1]) * 0.6, y[..., None])
    n = rng.integers(5, 9)
    freq = rng.uniform(1.5, 3.5)
    for i in range(n):
        k = i / (n - 1)
        h = 0.2 + k * 0.75 + 0.06 * np.sin(x * math.pi * freq + i * rng.uniform(0.6, 1.4)) + 0.03 * np.sin(x * math.pi * freq * 2.3 + i)
        m = np.clip((y - h) * SIZE / 3, 0, 1)[..., None]
        c = lerp(hex_rgb(pal[2]), hex_rgb(pal[3]) if i % 2 else hex_rgb(pal[1]), k)
        c = lerp(c, hex_rgb(pal[0]), k * 0.45)
        img = img * (1 - m) + c * m
    return img


def style_orbits(rng, pal, x, y):
    img = lerp(hex_rgb(pal[0]), hex_rgb(pal[1]) * 0.45, np.clip(np.sqrt((x - 0.5) ** 2 + (y - 0.5) ** 2) * 1.4, 0, 1)[..., None])
    img = img[..., ::-1][..., ::-1]
    cx, cy = rng.uniform(0.35, 0.65), rng.uniform(0.35, 0.65)
    d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2)
    for i in range(rng.integers(5, 9)):
        r = 0.08 + i * rng.uniform(0.05, 0.075)
        w = rng.uniform(0.006, 0.02)
        ring = np.clip(1 - np.abs(d - r) / w, 0, 1)
        ang = np.arctan2(y - cy, x - cx)
        gap = (np.sin(ang * rng.integers(1, 4) + rng.uniform(0, 6)) > rng.uniform(-0.6, 0.3)).astype(np.float32)
        m = (ring * gap * rng.uniform(0.5, 1))[..., None]
        img = img * (1 - m) + hex_rgb(pal[1 + i % 3]) * m
    img = blob(img, x, y, cx, cy, 0.09, hex_rgb(pal[3]), 0.95)
    return img


def style_shapes(rng, pal, x, y):
    img = lerp(hex_rgb(pal[1]) * 0.5, hex_rgb(pal[0]), np.clip(x * 0.6 + y * 0.6, 0, 1)[..., None])
    for _ in range(rng.integers(4, 7)):
        c = hex_rgb(pal[rng.integers(1, 4)])
        a = rng.uniform(0.45, 0.85)
        if rng.random() < 0.5:
            cx, cy, r = rng.uniform(0.1, 0.9), rng.uniform(0.1, 0.9), rng.uniform(0.12, 0.35)
            m = np.clip((r - np.sqrt((x - cx) ** 2 + (y - cy) ** 2)) * SIZE / 2, 0, 1)
        else:
            ang = rng.uniform(0, math.pi)
            u = (x - 0.5) * math.cos(ang) + (y - 0.5) * math.sin(ang)
            v = -(x - 0.5) * math.sin(ang) + (y - 0.5) * math.cos(ang)
            cu, cv, hw, hh = rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), rng.uniform(0.1, 0.35), rng.uniform(0.04, 0.16)
            m = np.clip((np.minimum(hw - np.abs(u - cu), hh - np.abs(v - cv))) * SIZE / 2, 0, 1)
        m = (m * a)[..., None]
        img = img * (1 - m) + c * m
    return img


def style_dunes(rng, pal, x, y):
    img = lerp(hex_rgb(pal[3]) * 0.85, hex_rgb(pal[2]), np.clip(y * 1.6, 0, 1)[..., None])
    img = blob(img, x, y, rng.uniform(0.2, 0.8), rng.uniform(0.1, 0.3), 0.18, hex_rgb(pal[3]), 0.9)
    for i in range(4):
        base = 0.45 + i * 0.13
        h = base + 0.08 * np.sin((x + rng.uniform(0, 1)) * math.pi * rng.uniform(0.8, 1.8)) * (1 - i * 0.15)
        m = np.clip((y - h) * SIZE / 2.5, 0, 1)[..., None]
        shade = lerp(hex_rgb(pal[1]), hex_rgb(pal[0]), i / 3)
        side = np.clip(0.5 + 0.5 * np.sin((x + i) * math.pi * 1.3), 0, 1)[..., None]
        c = lerp(shade, shade * 0.75, side * 0.5)
        img = img * (1 - m) + c * m
    return img


STYLES = [style_mesh, style_sun, style_waves, style_orbits, style_shapes, style_dunes]


def vignette(img, x, y, k=0.35):
    d = np.sqrt((x - 0.5) ** 2 + (y - 0.5) ** 2) / 0.72
    return img * (1 - k * np.clip(d, 0, 1) ** 2)[..., None]


def grain(rng, img, amount=7.0):
    n = rng.normal(0, amount, (SIZE, SIZE, 1)).astype(np.float32)
    return img + n


def dominant(img: np.ndarray) -> str:
    """Web `useDominantColor` bilan bir xil g'oya: to'yingan ranglarga ko'proq og'irlik (kichraytirilgan rasm)."""
    small = np.asarray(Image.fromarray(img).resize((24, 24), Image.BILINEAR)).reshape(-1, 3).astype(np.float32)
    mx, mn = small.max(1), small.min(1)
    sat = (mx - mn) / np.maximum(mx, 1)
    w = (0.05 + sat**2) * (mx / 255 + 0.2)
    c = (small * w[:, None]).sum(0) / w.sum()
    # Rang to'yinganligi va yorqinligini oshiramiz (pleyer foni `darken` bilan yana to'qlashadi).
    import colorsys

    h, s_, v = colorsys.rgb_to_hsv(*(c / 255))
    r, g, b = colorsys.hsv_to_rgb(h, min(1, max(s_ * 1.25, 0.45)), min(1, max(v, 0.62)))
    return '#%02x%02x%02x' % (round(r * 255), round(g * 255), round(b * 255))


def encode(im: Image.Image) -> bytes:
    for q in (82, 76, 70, 64, 58, 52, 46):
        buf = io.BytesIO()
        im.save(buf, 'JPEG', quality=q, optimize=True, progressive=True, subsampling=2)
        if buf.tell() <= MAX_BYTES:
            return buf.getvalue()
    return buf.getvalue()


def main() -> int:
    for d in OUT_DIRS:
        os.makedirs(d, exist_ok=True)
    x, y = grid()
    colors: list[str] = []
    total = 0
    for i in range(COUNT):
        rng = np.random.default_rng(20260 + i * 7919)
        pal = PALETTES[(i * 5 + i // len(STYLES)) % len(PALETTES)]  # (palitra, uslub) juftliklari takrorlanmaydi
        style = STYLES[i % len(STYLES)]
        img = style(rng, pal, x, y)
        img = vignette(img, x, y, rng.uniform(0.2, 0.45))
        img = np.clip(img, 0, 255).astype(np.uint8)
        im = Image.fromarray(img).filter(ImageFilter.GaussianBlur(0.6))
        arr = grain(rng, np.asarray(im).astype(np.float32), rng.uniform(4, 8))
        arr = np.clip(arr, 0, 255).astype(np.uint8)
        data = encode(Image.fromarray(arr))
        name = f'c{i + 1:02d}.jpg'
        for d in OUT_DIRS:
            with open(os.path.join(d, name), 'wb') as f:
                f.write(data)
        colors.append(dominant(arr))
        total += len(data)
    header = '/** Avtomatik: apps/mobile/assets/source/gen-mock-covers.py. Mock muqovalarning asosiy ranglari (cNN.jpg tartibida). */\n'
    body = 'export const MOCK_COVER_COLORS = [\n' + ''.join(f"  '{c}',\n" for c in colors) + '] as const;\n'
    # Faqat mobil: `getCoverColor` URL'dan rang ololmaydi (web rasmni o'zi o'qiydi — `useDominantColor`).
    with open(os.path.join(ROOT, 'apps/mobile/src/api/mock/coverPalette.ts'), 'w') as f:
        f.write(header + body)
    print(f'{COUNT} muqova, jami {total / 1024:.0f} KB (o\'rtacha {total / COUNT / 1024:.1f} KB)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
