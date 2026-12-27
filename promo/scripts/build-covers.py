#!/usr/bin/env python3
"""Premyera videosi uchun 24 ta o'ylab topilgan albom muqovasi (abstrakt grafika) → public/premiere/covers.jpg (6×4).
Haqiqiy san'atkor yoki albom ishlatilmaydi. Kerak: numpy, pillow."""
from pathlib import Path
import numpy as np
from PIL import Image

S, K = 512, 2
N = S * K
y, x = np.mgrid[0:N, 0:N] / N
rng = np.random.default_rng(7)
hx = lambda s: np.array([int(s[i : i + 2], 16) for i in (0, 2, 4)]) / 255
PAL = [
    "2a0f05 ea580c facc15 fff3c4", "04211d 0d9488 5eead4 f0fdfa", "12082e 6d28d9 f472b6 fde68a", "071a33 2563eb 7dd3fc fefce8",
    "2b0713 e11d48 fb923c ffe4e6", "0b0b0d 3f3f46 facc15 fafafa", "10230f 4d7c0f bef264 fefce8", "1c0b2e a21caf fb7185 fef3c7",
]
aa = lambda d, w=1.5: np.clip(0.5 - d * N / w, 0, 1)  # masofadan silliq niqob


def put(im, m, c, a=1.0):
    im += (c - im) * (np.clip(m, 0, 1) * a)[..., None]


def cover(i):
    P = [hx(c) for c in PAL[(i * 3 + i // 8) % 8].split()]
    kind = i % 12
    g = np.clip(y * 0.75 + x * 0.25 + 0.0, 0, 1)[..., None]
    im = P[0] + (P[1] - P[0]) * g ** (1.2 if i % 2 else 0.8)
    r = lambda cx, cy: np.hypot(x - cx, y - cy)
    if kind == 0:  # quyosh va qumtepalar
        put(im, aa(r(0.5, 0.42) - 0.24), P[2])
        for k in range(4):
            put(im, aa(0.55 + 0.11 * k + 0.05 * np.sin(x * (5 + k) + k * 2) - y), P[1] * (0.9 - 0.2 * k))
    elif kind == 1:  # ustma-ust doiralar
        for k, (cx, cy, R) in enumerate([(0.36, 0.38, 0.27), (0.64, 0.5, 0.27), (0.42, 0.68, 0.22)]):
            put(im, aa(r(cx, cy) - R), P[k + 1], 0.82)
    elif kind == 2:  # sakkiz qirrali yulduz (girih)
        for R, c, a in ((0.42, P[1], 0.9), (0.32, P[2], 1), (0.2, P[0], 1), (0.1, P[3], 1)):
            u, v = np.abs(x - 0.5), np.abs(y - 0.5)
            d = np.minimum(np.maximum(u, v), (u + v) / 2**0.5) - R * 0.75
            put(im, aa(d), c, a)
    elif kind == 3:  # to'lqin chiziqlari
        for k in range(22):
            c = 0.1 + k * 0.038
            put(im, aa(np.abs(y - c - 0.075 * np.sin(x * 7 + k * 0.33) * np.sin(np.pi * x)) - 0.0065), P[2] + (P[3] - P[2]) * (k / 22))
    elif kind == 4:  # yoylar
        for k in range(6):
            put(im, aa(np.abs(r(0, 1) - 0.2 - k * 0.15) - 0.045), P[1 + k % 3])
    elif kind == 5:  # atlas (ikat) tishlari
        u = np.abs((x * 3) % 1 - 0.5)
        v = (y * 2.0 + (np.floor(x * 3) % 2) * 0.5) % 1
        d = u + np.abs(v - 0.5) * 0.9 + 0.02 * np.sin(y * 260)
        for lim, c in ((0.46, P[1]), (0.34, P[2]), (0.21, P[0]), (0.1, P[3])):
            put(im, np.clip((lim - d) * 60, 0, 1), c)
    elif kind == 6:  # yarim oy
        put(im, aa(r(0.5, 0.5) - 0.32) * (1 - aa(r(0.62, 0.42) - 0.27)), P[2])
        for k in range(46):
            a, b = rng.random(2)
            put(im, aa(r(a, b) - 0.002 - 0.004 * rng.random()), P[3], 0.8)
    elif kind == 7:  # diagonal bloklar
        d = (x + y) * 4
        for k in range(8):
            put(im, ((d >= k) & (d < k + 0.72)).astype(float), P[1 + k % 3], 0.92)
    elif kind == 8:  # vinil
        put(im, aa(r(0.5, 0.5) - 0.4), hx("0a0a0c"))
        put(im, aa(r(0.5, 0.5) - 0.39) * (0.5 + 0.5 * np.sin(r(0.5, 0.5) * 420)) * 0.16, P[3])
        put(im, aa(r(0.5, 0.5) - 0.15), P[2])
        put(im, aa(r(0.5, 0.5) - 0.02), P[0])
    elif kind == 9:  # gradient sharlar
        for cx, cy, R, c in ((0.3, 0.3, 0.55, P[2]), (0.8, 0.65, 0.6, P[1]), (0.35, 0.9, 0.45, P[3])):
            put(im, np.clip(1 - r(cx, cy) / R, 0, 1) ** 1.4, c, 0.95)
    elif kind == 10:  # ustunlar
        for k in range(9):
            H = 0.2 + 0.55 * abs(np.sin(k * 1.9 + i))
            d = np.maximum(np.abs(x - 0.14 - k * 0.09) - 0.03, np.abs(y - 0.5) - H / 2)
            put(im, aa(d), P[2] + (P[3] - P[2]) * (k / 9))
    else:  # gumbaz
        for k in range(5):
            R = 0.42 - k * 0.075
            d = np.where(y < 0.62, r(0.5, 0.62) - R, np.maximum(np.abs(x - 0.5) - R, y - 1.1))
            put(im, aa(d), P[(k + 1) % 4])
    im = im * (1.06 - 0.22 * y[..., None]) + rng.normal(0, 0.022, (N, N, 1))
    return Image.fromarray((np.clip(im, 0, 1) * 255).astype(np.uint8)).resize((S, S), Image.LANCZOS)


out = Image.new("RGB", (S * 6, S * 4))
for i in range(24):
    out.paste(cover(i), ((i % 6) * S, (i // 6) * S))
p = Path(__file__).resolve().parent.parent / "public/premiere"
p.mkdir(exist_ok=True)
out.save(p / "covers.jpg", quality=88)
