#!/usr/bin/env python3
"""ZoʻrNavo logotip aktivlarini tasdiqlangan manbadan qayta yaratadi.

Manbalar (mahsulot egasi tasdiqlagan, ikkalasi qora fonda):
  - source/zornavo-logo-approved.png     — belgi: oq lenta "Z" + oltin "Play" (1254×1254);
  - source/zornavo-wordmark-approved.png — yozuv: oq geometrik "ZOʻRNAVO", ʻ manbada qizil (1536×1024).
Shakllar O'ZGARTIRILMAYDI — skript ularni fondan ajratadi, vektorga o'giradi va platformalar uchun joylaydi.
Yagona o'zgarish — mahsulot egasi qarori: ʻ belgisi qizil emas, brend oltini `#FACC15`.

Bosqichlar:
  1. trace          — manbadan `mark.png` (shaffof fon), `mark.svg` (vektor), tekis siluetlar va
                      `packages/brand/src/logo-mark.ts` (React komponentlari uchun SVG ma'lumotlari).
  2. trace-wordmark — yozuv manbasidan `wordmark-model.json` va `packages/brand/src/logo-wordmark.ts`.
  3. export         — wordmark.svg / wordmark-dark.svg, lockup va barcha platforma fayllari
                      (mobil ikonkalar, splash, bildirishnoma, favicon, PWA, OpenGraph).

Ishga tushirish (repo ildizidan):
  pip install -r packages/brand/scripts/requirements.txt
  python3 packages/brand/scripts/build-logo-assets.py                  # hamma bosqich
  python3 packages/brand/scripts/build-logo-assets.py trace-wordmark   # faqat yozuvni qayta vektorlash
  python3 packages/brand/scripts/build-logo-assets.py export           # faqat platforma fayllari
"""
from __future__ import annotations

import io
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parents[3]
BRAND = ROOT / 'packages/brand'
LOGO = BRAND / 'assets/logo'
SOURCE = LOGO / 'source/zornavo-logo-approved.png'
WORD_SOURCE = LOGO / 'source/zornavo-wordmark-approved.png'

GOLD = '#facc15'
WHITE = '#ffffff'
INK = '#09090b'  # brend foni (colors.bg.primary)
ICON_BG = (0, 0, 0)  # tasdiqlangan ikonka foni — sof qora (manbadagidek)
GOLD_BAR = '#FACC15'  # yozuvdagi ʻ belgisi (manbada qizil; mahsulot egasi qarori — brend oltini)

# Belgi kadri: manbadagi belgi chegarasi (bbox) markazida 760×760 kvadrat (manba pikselida).
FRAME = 760
FLAT_GAP = 14  # bir rangli versiyada Z va Play orasidagi tirqish (kadr birligida, ≈2% eni)
TRACE_SCALE = 4  # trassirovka uchun niqob kattalashtiriladi (silliq egri chiziqlar)


# ---------------------------------------------------------------------------------------------
# 1-bosqich: ajratish va vektorlash
# ---------------------------------------------------------------------------------------------

def _largest(mask: np.ndarray, k: int = 1) -> np.ndarray:
    lab, n = ndi.label(mask)
    if n == 0:
        return mask
    sizes = ndi.sum(mask, lab, range(1, n + 1))
    keep = np.argsort(sizes)[::-1][:k] + 1
    return np.isin(lab, keep)


def extract():
    """Manbadan belgini ajratadi: qora fon → shaffof, burchakdagi oq piksellar va tashqi nur olib tashlanadi."""
    src = np.array(Image.open(SOURCE).convert('RGB')).astype(float)
    h, w, _ = src.shape
    mx = src.max(-1)
    # Belgi — markazdagi eng katta yorug' bo'lak (oq burchaklar chetda, ular tushib qoladi).
    lab, n = ndi.label(mx > 60)
    best, best_size = 0, 0
    for i, sl in enumerate(ndi.find_objects(lab), 1):
        cy, cx = (sl[0].start + sl[0].stop) / 2, (sl[1].start + sl[1].stop) / 2
        size = int((lab[sl] == i).sum())
        if 0.2 * h < cy < 0.8 * h and 0.2 * w < cx < 0.8 * w and size > best_size:
            best, best_size = i, size
    core = lab == best
    # Lenta va oltin qism bir-biriga tegib turadi, lekin ehtiyot uchun yaqin bo'laklarni ham qo'shamiz.
    near = ndi.binary_dilation(core, iterations=8)
    lab2, _ = ndi.label(mx > 60)
    ids = np.unique(lab2[near & (mx > 60)])
    core = np.isin(lab2, ids[ids > 0])
    region = ndi.binary_dilation(core, iterations=6)
    # Alfa yorqinlikdan: qora → 0, chet piksellari (antialias) → oraliq, lenta soyalari (≥130) → 1.
    # 30 dan past qiymatlar (oltin atrofidagi xira nur) tashlanadi.
    alpha = np.clip((mx - 30) / 70, 0, 1) * region
    opaque = alpha >= 0.999
    _, (iy, ix) = ndi.distance_transform_edt(~opaque, return_indices=True)
    rgb = src[iy, ix]  # chet piksellari rangi — eng yaqin to'liq piksel (qora "halo" bo'lmasin)
    ys, xs = np.nonzero(alpha > 0.5)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    fx, fy = int(round(cx - FRAME / 2)), int(round(cy - FRAME / 2))
    sl = (slice(fy, fy + FRAME), slice(fx, fx + FRAME))
    return dict(
        rgb=rgb[sl], alpha=alpha[sl], src=src[sl],
        bbox=(x0 - fx, y0 - fy, x1 - fx, y1 - fy),
    )


def _potrace(mask_soft: np.ndarray, opttolerance: float = 0.8) -> str:
    import potrace

    s = TRACE_SCALE
    hh, ww = mask_soft.shape
    big = Image.fromarray((np.clip(mask_soft, 0, 1) * 255).astype(np.uint8)).resize((ww * s, hh * s), Image.BICUBIC)
    bm = potrace.Bitmap(~(np.array(big) > 127))  # potracer False piksellarni to'ldirilgan deb oladi
    curves = bm.trace(turdsize=200, turnpolicy=potrace.POTRACE_TURNPOLICY_MINORITY, alphamax=1.2,
                      opticurve=True, opttolerance=opttolerance)

    def f(v: float) -> str:
        t = f'{v / s:.1f}'
        return t[:-2] if t.endswith('.0') else t

    out = []
    for c in curves:
        out.append(f'M{f(c.start_point.x)} {f(c.start_point.y)}')
        for seg in c.segments:
            if seg.is_corner:
                out.append(f'L{f(seg.c.x)} {f(seg.c.y)}L{f(seg.end_point.x)} {f(seg.end_point.y)}')
            else:
                out.append(f'C{f(seg.c1.x)} {f(seg.c1.y)} {f(seg.c2.x)} {f(seg.c2.y)} {f(seg.end_point.x)} {f(seg.end_point.y)}')
        out.append('Z')
    return ''.join(out)


def _fit_gradient(rgb: np.ndarray, mask: np.ndarray, bins: int = 16) -> dict:
    """Maydon ranglarini bir yo'nalishli chiziqli gradient bilan yaqinlashtiradi (eng yaxshi burchak + bosqichlar)."""
    m = ndi.binary_erosion(mask, iterations=2)
    ys, xs = np.nonzero(m)
    col = rgb[ys, xs]
    best = None
    for deg in range(0, 180, 2):
        th = np.radians(deg)
        t = xs * np.cos(th) + ys * np.sin(th)
        lo, hi = np.percentile(t, [0.5, 99.5])
        bi = np.clip(((t - lo) / (hi - lo) * bins).astype(int), 0, bins - 1)
        cnt = np.bincount(bi, minlength=bins)
        means = np.stack([np.bincount(bi, col[:, j], minlength=bins) / np.maximum(cnt, 1) for j in range(3)], 1)
        err = float(((col - means[bi]) ** 2).sum())
        if best is None or err < best[0]:
            best = (err, th, lo, hi, means, cnt)
    err, th, lo, hi, means, cnt = best
    ok = cnt > 0
    k = np.arange(bins)
    for j in range(3):
        means[:, j] = np.interp(k, k[ok], means[ok, j])
    cx, cy = xs.mean(), ys.mean()
    d = np.array([np.cos(th), np.sin(th)])
    t0 = cx * d[0] + cy * d[1]
    p1 = np.array([cx, cy]) + (lo - t0) * d
    p2 = np.array([cx, cy]) + (hi - t0) * d
    stops = [[round((i + 0.5) / bins, 3), '#%02x%02x%02x' % tuple(np.clip(means[i], 0, 255).round().astype(int))]
             for i in range(bins)]
    return dict(x1=round(float(p1[0]), 1), y1=round(float(p1[1]), 1), x2=round(float(p2[0]), 1), y2=round(float(p2[1]), 1),
                stops=stops, rms=float(np.sqrt(err / len(xs) / 3)))


def build_model(ex: dict) -> dict:
    rgb, al, src = ex['rgb'], ex['alpha'], ex['src']
    h, w = al.shape
    mx = rgb.max(-1)
    sat = (mx - rgb.min(-1)) / np.maximum(mx, 1)
    solid = al > 0.5
    xx = np.arange(w)[None, :].repeat(h, 0)
    rib = _largest(solid & (sat <= 0.5))
    seam = int(np.percentile(np.nonzero(rib)[1], 99.9))  # lenta va oltin uchburchak tutashgan vertikal chiziq
    gold = _largest(solid & (sat > 0.3) & (xx >= seam - 1))
    gold = _largest(ndi.binary_fill_holes(ndi.binary_closing(ndi.binary_opening(gold, np.ones((3, 3))), iterations=2)))

    # Lentani burilish chiziqlari (yorqinlik keskin o'zgaradigan joylar) bo'yicha yuzalarga ajratamiz.
    lum = ndi.gaussian_filter(0.3 * rgb[..., 0] + 0.59 * rgb[..., 1] + 0.11 * rgb[..., 2], 1.2)
    grad = np.hypot(ndi.sobel(lum, 0), ndi.sobel(lum, 1))
    inner = ndi.binary_erosion(rib, iterations=5)
    crease = ndi.binary_dilation((grad > 60) & inner, iterations=1)
    lab, n = ndi.label(inner & ~crease)
    sizes = ndi.sum(np.ones_like(lab), lab, range(1, n + 1))
    ids = [i + 1 for i, v in enumerate(sizes) if v > 800]
    lab[~np.isin(lab, ids)] = 0
    _, (iy, ix) = ndi.distance_transform_edt(lab == 0, return_indices=True)
    full = lab[iy, ix]
    base = np.median(rgb[ndi.binary_dilation(crease, iterations=1) & inner], axis=0).astype(int)

    ribbon_d = _potrace(ndi.gaussian_filter(al * ndi.binary_dilation(rib, iterations=3), 0.8))
    facets = []
    for fid in ids:
        fm = (full == fid) & rib
        g = _fit_gradient(rgb, fm)
        # Tashqi cheti lenta silueti bilan kesiladi (clipPath), shuning uchun bu yerda faqat ichki chegaralar muhim.
        d = _potrace(ndi.gaussian_filter((ndi.binary_dilation(fm, iterations=2) & ndi.binary_dilation(rib, iterations=4)).astype(float), 2.5), 1.5)
        facets.append(dict(d=d, gradient=g))
    # Oltin qism: nurni hisobga olmaslik uchun yuqoriroq yorqinlik chegarasi; chap cheti seam bo'yicha kesiladi.
    mx0 = src.max(-1)
    gsoft = np.clip((mx0 - 70) / 80, 0, 1) * (xx >= seam - 5) * ndi.binary_dilation(gold, iterations=5)
    gold_d = _potrace(ndi.gaussian_filter(gsoft, 1.0))
    gold_g = _fit_gradient(rgb, gold, 20)
    # Bir rangli siluet: lenta + oltin bitta shakl, Z va Play orasida tirqish (kichik o'lchamlarda ham ajralib tursin).
    fsoft = np.clip((mx0 - 70) / 80, 0, 1) * ndi.binary_dilation(solid, iterations=3)
    fsoft[:, seam - 1:seam + FLAT_GAP - 1] = 0
    flat_d = _potrace(ndi.gaussian_filter(fsoft, 0.9))
    for i, f in enumerate(facets):
        print(f'  facet {i}: gradient rms {f["gradient"]["rms"]:.1f}')
    print(f'  gold: gradient rms {gold_g["rms"]:.1f}; seam x={seam}')
    return dict(
        size=FRAME, bbox=[int(v) for v in ex['bbox']], seam=seam,
        ribbon=dict(d=ribbon_d, fill='#%02x%02x%02x' % tuple(base)),
        facets=facets,
        gold=dict(d=gold_d, clipX=seam - 2, gradient=gold_g),
        flat=flat_d,
    )


def _grad_xml(gid: str, g: dict) -> str:
    stops = ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in g['stops'])
    return (f'<linearGradient id="{gid}" gradientUnits="userSpaceOnUse" x1="{g["x1"]}" y1="{g["y1"]}" '
            f'x2="{g["x2"]}" y2="{g["y2"]}">{stops}</linearGradient>')


def mark_svg_body(model: dict, prefix: str = 'zn') -> tuple[str, str]:
    """(defs, body) — boshqa SVG ichiga joylash uchun ham ishlatiladi."""
    s = model['size']
    defs = [f'<clipPath id="{prefix}-ribbon"><path fill-rule="evenodd" d="{model["ribbon"]["d"]}"/></clipPath>',
            f'<clipPath id="{prefix}-gold-clip"><rect x="{model["gold"]["clipX"]}" y="0" width="{s}" height="{s}"/></clipPath>',
            _grad_xml(f'{prefix}-gold', model['gold']['gradient'])]
    body = [f'<path clip-path="url(#{prefix}-gold-clip)" fill="url(#{prefix}-gold)" d="{model["gold"]["d"]}"/>',
            f'<path fill="{model["ribbon"]["fill"]}" fill-rule="evenodd" d="{model["ribbon"]["d"]}"/>',
            f'<g clip-path="url(#{prefix}-ribbon)">']
    for i, f in enumerate(model['facets']):
        defs.append(_grad_xml(f'{prefix}-f{i}', f['gradient']))
        body.append(f'<path fill="url(#{prefix}-f{i})" d="{f["d"]}"/>')
    body.append('</g>')
    return ''.join(defs), ''.join(body)


def mark_svg(model: dict) -> str:
    s = model['size']
    defs, body = mark_svg_body(model)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {s} {s}" width="{s}" height="{s}">'
            f'<title>ZoʻrNavo</title><defs>{defs}</defs>{body}</svg>\n')


def flat_svg_body(model: dict, color: str) -> str:
    return f'<path fill="{color}" fill-rule="evenodd" d="{model["flat"]}"/>'


def flat_svg(model: dict, color: str) -> str:
    s = model['size']
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {s} {s}" width="{s}" height="{s}">'
            f'<title>ZoʻrNavo</title>{flat_svg_body(model, color)}</svg>\n')


def write_ts(model: dict) -> None:
    data = dict(
        viewBox=f'0 0 {model["size"]} {model["size"]}', size=model['size'],
        ribbon=model['ribbon'],
        facets=[dict(d=f['d'], gradient={k: v for k, v in f['gradient'].items() if k != 'rms'}) for f in model['facets']],
        gold=dict(d=model['gold']['d'], clipX=model['gold']['clipX'],
                  gradient={k: v for k, v in model['gold']['gradient'].items() if k != 'rms'}),
        flat=model['flat'],
    )
    ts = f'''/**
 * ZoʻrNavo belgisi (oq lenta "Z" + oltin "Play") — SVG ma'lumotlari.
 * AVTOMATIK YARATILGAN: `python3 packages/brand/scripts/build-logo-assets.py`. Qo'lda tahrirlamang.
 * Manba: packages/brand/assets/logo/source/zornavo-logo-approved.png (tasdiqlangan; shakl o'zgartirilmaydi).
 *
 * Chizish tartibi: gold (clipX dan o'ngi) → ribbon (asos rang) → facets (ribbon silueti bilan kesilgan).
 * Bir rangli versiya (bildirishnoma, monoxrom, yorug' fon): `flat` — bitta siluet.
 */
export interface LogoGradient {{
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** [offset 0..1, rang] */
  stops: ReadonlyArray<readonly [number, string]>;
}}

export interface LogoMarkData {{
  viewBox: string;
  size: number;
  ribbon: {{ d: string; fill: string }};
  facets: ReadonlyArray<{{ d: string; gradient: LogoGradient }}>;
  gold: {{ d: string; clipX: number; gradient: LogoGradient }};
  /** Bir rangli siluet (Z va Play orasida tirqish bilan). */
  flat: string;
}}

export const zornavoMark: LogoMarkData = {json.dumps(data, ensure_ascii=False, indent=2)};
'''
    (BRAND / 'src/logo-mark.ts').write_text(ts)


def stage_trace() -> None:
    print('trace: manbadan belgini ajratish')
    ex = extract()
    rgba = np.dstack([ex['rgb'], ex['alpha'] * 255]).round().clip(0, 255).astype(np.uint8)
    native = Image.fromarray(rgba)
    native.resize((1024, 1024), Image.LANCZOS).save(LOGO / 'mark.png', optimize=True)
    model = build_model(ex)
    (LOGO / 'mark.svg').write_text(mark_svg(model))
    (LOGO / 'mark-flat-white.svg').write_text(flat_svg(model, WHITE))
    (LOGO / 'mark-flat-black.svg').write_text(flat_svg(model, INK))
    (LOGO / 'mark-model.json').write_text(json.dumps(model))
    write_ts(model)
    svg_png(LOGO / 'mark-flat-white.svg', 1024).save(LOGO / 'mark-flat-white.png', optimize=True)


# ---------------------------------------------------------------------------------------------
# 2-bosqich: wordmark (tasdiqlangan "ZOʻRNAVO" yozuvi) — ajratish va vektorlash
# ---------------------------------------------------------------------------------------------
#
# Harflar geometrik (asosan to'g'ri qirralar, O va R da yumaloq burchaklar). potrace bunday shakllarda
# to'g'ri qirralarni to'lqinlantiradi va o'tkir burchaklarni yumaloqlaydi, shuning uchun yozuv uchun
# "chiziq + egri" usuli ishlatiladi: subpiksel kontur (marching squares) → uzun to'g'ri qirralar eng kichik
# kvadratlar bilan chiziqqa moslanadi (qo'shni chiziqlar kesishmasi = o'tkir burchak), qolgan qismlar
# qo'shni chiziqlarga urinma kubik Bézier egri bilan (Schneider algoritmi) yaqinlashtiriladi.

WORD_CAP = 100.0  # wordmark koordinatalari: bosh harf balandligi = 100 birlik


def _cross2(u, v):
    v = np.asarray(v)
    return u[0] * v[..., 1] - u[1] * v[..., 0]


def _unit(v):
    n = float(np.hypot(*v))
    return v / n if n > 1e-9 else v


def _resample(P: np.ndarray, step: float):
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
    n = max(8, int(d[-1] / step))
    t = np.linspace(0, d[-1], n, endpoint=False)
    return np.c_[np.interp(t, d, P[:, 0]), np.interp(t, d, P[:, 1])], d[-1] / n


def _bez(c, t):
    t = t[:, None]
    mt = 1 - t
    return mt ** 3 * c[0] + 3 * mt ** 2 * t * c[1] + 3 * mt * t ** 2 * c[2] + t ** 3 * c[3]


def _bez_fit1(P, t, t1, t2):
    """Berilgan urinma yo'nalishlarida eng kichik kvadratlar bilan kubik egri (Schneider)."""
    b0, b1, b2, b3 = (1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3
    A1, A2 = b1[:, None] * t1, b2[:, None] * t2
    C = np.array([[np.sum(A1 * A1), np.sum(A1 * A2)], [np.sum(A1 * A2), np.sum(A2 * A2)]])
    rhs = P - (b0 + b1)[:, None] * P[0] - (b2 + b3)[:, None] * P[-1]
    X = np.array([np.sum(A1 * rhs), np.sum(A2 * rhs)])
    seg = float(np.hypot(*(P[-1] - P[0])))
    try:
        a1, a2 = np.linalg.solve(C, X)
    except np.linalg.LinAlgError:
        a1 = a2 = seg / 3
    if not (1e-3 * seg < a1 < 2 * seg and 1e-3 * seg < a2 < 2 * seg):
        a1 = a2 = seg / 3
    return np.array([P[0], P[0] + a1 * t1, P[-1] + a2 * t2, P[-1]])


def _bez_reparam(c, P, t):
    for _ in range(3):
        q = _bez(c, t)
        tt = t[:, None]
        mt = 1 - tt
        d1 = 3 * mt ** 2 * (c[1] - c[0]) + 6 * mt * tt * (c[2] - c[1]) + 3 * tt ** 2 * (c[3] - c[2])
        d2 = 6 * mt * (c[2] - 2 * c[1] + c[0]) + 6 * tt * (c[3] - 2 * c[2] + c[1])
        num = np.sum((q - P) * d1, 1)
        den = np.sum(d1 * d1 + (q - P) * d2, 1)
        step = np.divide(num, den, out=np.zeros_like(num), where=np.abs(den) > 1e-9)
        t = np.clip(t - step, 0, 1)
    return t


def _fit_cubic(P, t1, t2, tol, depth=0):
    if len(P) < 3:
        s = float(np.hypot(*(P[-1] - P[0]))) / 3
        return [np.array([P[0], P[0] + s * t1, P[-1] + s * t2, P[-1]])]
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
    t = d / d[-1]
    c = _bez_fit1(P, t, t1, t2)
    for _ in range(4):
        if np.hypot(*(_bez(c, t) - P).T).max() <= tol:
            return [c]
        t = _bez_reparam(c, P, t)
        c = _bez_fit1(P, t, t1, t2)
    err = np.hypot(*(_bez(c, t) - P).T)
    if err.max() <= tol or depth > 12:
        return [c]
    k = int(np.clip(np.argmax(err), 2, len(P) - 3))
    tc = _unit(P[k - 1] - P[k + 1])
    return _fit_cubic(P[:k + 1], t1, tc, tol, depth + 1) + _fit_cubic(P[k:], -tc, t2, tol, depth + 1)


def _rdp_ring(P, eps):
    n = len(P)
    far = int(np.argmax(np.hypot(*(P - P[0]).T)))

    def rdp(i, j):
        Q = P[np.arange(i, j + 1) % n]
        ch = Q[-1] - Q[0]
        L = float(np.hypot(*ch))
        d = np.abs(_cross2(ch / L, Q - Q[0])) if L > 1e-9 else np.hypot(*(Q - Q[0]).T)
        k = int(np.argmax(d))
        if d[k] > eps and 0 < k < len(Q) - 1:
            return rdp(i, i + k)[:-1] + rdp(i + k, j)
        return [i, j]

    return [x % n for x in rdp(0, far)[:-1] + rdp(far, n)[:-1]]


def _seg_dist(Q, p, q):
    v = q - p
    L2 = float(np.dot(v, v))
    t = np.clip(((Q - p) @ v) / L2, 0, 1) if L2 > 1e-12 else np.zeros(len(Q))
    return np.hypot(*(Q - (p + t[:, None] * v)).T)


def _fit_line(Q):
    c = Q.mean(0)
    return c, np.linalg.svd(Q - c)[2][0]


def _intersect(c1, d1, c2, d2):
    A = np.array([d1, -d2]).T
    if abs(np.linalg.det(A)) < 1e-6:
        return None
    return c1 + np.linalg.solve(A, c2 - c1)[0] * d1


def trace_geometric(C, *, step=0.25, eps=0.3, lmin=8.0, tol=0.3, trim=0.75, corner_r=0.6, merge_deg=6.0,
                    sag_max=0.1, sag_len=16.0, dtol=0.35, dtol_end=0.12, lead=1.0):
    """Yopiq kontur (N×2, manba pikselida) → [('L', p0, p1) | ('C', [p0, c1, c2, p1])]."""
    if np.allclose(C[0], C[-1]):
        C = C[:-1]
    P, ds = _resample(np.vstack([C, C[:1]]), step)
    n = len(P)
    V = _rdp_ring(P, eps)
    m = len(V)
    L = [((V[(i + 1) % m] - V[i]) % n) * ds for i in range(m)]
    long_ = [v >= lmin for v in L]
    # Yoy vatari (egri chiziq ustidagi uzunroq qirra) chiziq deb olinmasin: qirra bo'ylab bukilish o'lchanadi.
    for i in range(m):
        if long_[i] and L[i] < sag_len:
            Q = P[np.arange(V[i], V[i] + int(round(L[i] / ds)) + 1) % n]
            u = _unit(Q[-1] - Q[0])
            c2 = np.polyfit((Q - Q[0]) @ u, _cross2(u, Q - Q[0]), 2)[0]
            if abs(c2) * (L[i] / 2) ** 2 > sag_max:
                long_[i] = False
    # Deyarli bir chiziqda yotgan qo'shni uzun qirralar birlashtiriladi.
    changed = True
    while changed and m > 2:
        changed = False
        for i in range(m):
            j = (i + 1) % m
            if long_[i] and long_[j]:
                u, w = _unit(P[V[j]] - P[V[i]]), _unit(P[V[(j + 1) % m]] - P[V[j]])
                if np.degrees(np.arccos(np.clip(np.dot(u, w), -1, 1))) < merge_deg:
                    L[i] += L[j]
                    del V[j], L[j], long_[j]
                    m -= 1
                    changed = True
                    break
    if not any(long_):
        t0 = _unit(P[1] - P[-1])
        return [('C', c) for c in _fit_cubic(np.vstack([P, P[:1]]), t0, -t0, tol)]
    r = long_.index(True)
    V, L, long_ = V[r:] + V[:r], L[r:] + L[:r], long_[r:] + long_[:r]
    longs = [i for i in range(m) if long_[i]]
    tk = int(round(trim / ds))
    lines, mids, rng = {}, {}, {}
    for i in longs:
        a, b = V[i], V[i] + int(round(L[i] / ds))
        idx = np.arange(a + tk, b - tk + 1) % n
        lines[i] = _fit_line(P[idx] if len(idx) >= 3 else P[np.arange(a, b + 1) % n])
        mids[i] = (a + b) // 2
    # Har bir chiziq kontur undan dtol dan uzoqlashmaguncha cho'ziladi, butun qism bo'yicha qayta moslanadi,
    # so'ng uchlari aniqroq chegaragacha (dtol_end) qisqartiriladi — egri chiziq aynan shu yerdan boshlanadi.
    for k, i in enumerate(longs):
        prv = mids[longs[k - 1]] - (n if k == 0 else 0)
        nxt = mids[longs[(k + 1) % len(longs)]] + (n if k == len(longs) - 1 else 0)

        def dist(q, i=i):
            return abs(_cross2(lines[i][1], P[q % n] - lines[i][0]))

        a = b = mids[i]
        while a - 1 > prv and dist(a - 1) <= dtol:
            a -= 1
        while b + 1 < nxt and dist(b + 1) <= dtol:
            b += 1
        c, d = _fit_line(P[np.arange(a, b + 1) % n])
        lines[i] = (c, d if np.dot(d, P[b % n] - P[a % n]) >= 0 else -d)
        while b - a > 4 and dist(b) > dtol_end:
            b -= 1
        while b - a > 4 and dist(a) > dtol_end:
            a += 1
        rng[i] = (a, b)

    def proj(c, d, p):
        return c + np.dot(p - c, d) * d

    starts, ends, curves = {}, {}, {}
    for k, i in enumerate(longs):
        wrap = n if k == len(longs) - 1 else 0
        j = longs[(k + 1) % len(longs)]
        (c1, d1), (c2, d2) = lines[i], lines[j]
        a, b = rng[i][1], rng[j][0] + wrap
        Q = P[np.arange(a, max(a, b) + 1) % n]
        X = _intersect(c1, d1, c2, d2)
        sharp = False
        if X is not None:
            ang = np.degrees(np.arccos(np.clip(np.dot(d1, d2), -1, 1)))
            pa, pb = proj(c1, d1, P[a % n]), proj(c2, d2, P[b % n])
            ahead = np.dot(X - pa, d1) >= -0.5 and np.dot(pb - X, d2) >= -0.5
            if ang > 12 and ahead and (b - a) * ds <= 6.0:
                sharp = np.minimum(_seg_dist(Q, pa, X), _seg_dist(Q, X, pb)).max() <= corner_r
        if sharp:
            ends[i] = starts[j] = X
            curves[i] = None
            continue
        # Egri chiziq chiziqdan biroz oldinroq boshlanadi — silliq (G1) o'tish, "tirsak" qolmasin.
        lk = int(round(lead / ds))
        a = min(a, max(mids[i], a - lk))
        b = max(b, min(b + lk, mids[j] + wrap))
        Q = P[np.arange(a, b + 1) % n]
        pa, pb = proj(c1, d1, P[a % n]), proj(c2, d2, P[b % n])
        ends[i], starts[j] = pa, pb
        curves[i] = _fit_cubic(np.vstack([pa, Q[1:-1], pb]) if len(Q) > 2 else np.vstack([pa, pb]), d1, -d2, tol)
    out = []
    for i in longs:
        out.append(('L', starts[i], ends[i]))
        for c in curves[i] or []:
            # Deyarli tekis egri (boshqaruv nuqtalari vatardan ≤ 0.15 px) — chiziq: bir xil chiziladi, ma'lumot toza.
            ch = c[3] - c[0]
            Lc = float(np.hypot(*ch))
            flat = Lc > 1e-6 and max(abs(_cross2(ch / Lc, c[j] - c[0])) for j in (1, 2)) <= 0.15
            out.append(('L', c[0], c[3]) if flat else ('C', c))
    return out


def _segs_d(contours, tf) -> str:
    """Segmentlar → SVG path (tf: manba nuqtasi → chiqish koordinatasi, 2 kasr)."""
    def f(v: float) -> str:
        s = f'{v:.2f}'.rstrip('0').rstrip('.')
        return '0' if s == '-0' else s

    def pt(p):
        x, y = tf(p)
        return f'{f(x)} {f(y)}'

    o = []
    for segs in contours:
        first = segs[0][1] if segs[0][0] == 'L' else segs[0][1][0]
        o.append(f'M{pt(first)}')
        for s in segs:
            if s[0] == 'L':
                o.append(f'L{pt(s[2])}')
            else:
                o.append('C' + ' '.join(pt(s[1][j]) for j in (1, 2, 3)))
        o.append('Z')
    return ''.join(o)


def trace_wordmark() -> dict:
    from skimage.measure import find_contours

    src = np.array(Image.open(WORD_SOURCE).convert('RGB')).astype(float)
    mx = src.max(-1)
    # ʻ belgisi — qizg'ish piksellar (manbada qizil; brendda oltin bilan almashtiriladi). Harflar — qolgan yorug' qism.
    red = ndi.binary_dilation((src[..., 0] - src[..., 1] > 60) & (mx > 120), iterations=4)
    red = _largest(red)
    alpha_bar = np.clip(src[..., 0] / np.percentile(src[..., 0][red & (mx > 120)], 50), 0, 1) * red
    alpha_let = np.clip(mx / 255, 0, 1) * ~red
    ys, xs = np.nonzero(mx > 60)
    pad = 4
    y0, y1, x0, x1 = ys.min() - pad, ys.max() + pad + 1, xs.min() - pad, xs.max() + pad + 1

    def contours(al):
        c = np.pad(al[y0:y1, x0:x1], 2)
        # find_contours (qator, ustun) qaytaradi; piksel markazi +0.5 da
        cs = [cc[:, ::-1] + 0.5 - 2 for cc in find_contours(c, 0.5) if len(cc) > 20]
        return [trace_geometric(cc) for cc in cs]

    letters, bar = contours(alpha_let), contours(alpha_bar)

    def pts(cs):
        return np.array([p for segs in cs for s in segs for p in ([s[1], s[2]] if s[0] == 'L' else list(s[1]))])

    lp, bp = pts(letters), pts(bar)
    cap_top, baseline = float(lp[:, 1].min()), float(lp[:, 1].max())
    k = WORD_CAP / (baseline - cap_top)
    allp = np.vstack([lp, bp])
    ox, oy = float(allp[:, 0].min()), float(allp[:, 1].min())

    def tf(p):
        return ((p[0] - ox) * k, (p[1] - oy) * k)

    w = (float(allp[:, 0].max()) - ox) * k
    h = (float(allp[:, 1].max()) - oy) * k
    model = dict(
        width=round(w, 2), height=round(h, 2), capTop=round((cap_top - oy) * k, 2), baseline=round((baseline - oy) * k, 2),
        letters=_segs_d(letters, tf), bar=_segs_d(bar, tf),
        source=dict(origin=[x0 + ox, y0 + oy], scale=k),  # manba piksel → wordmark birligi (tekshiruv uchun)
    )
    nseg = sum(len(s) for s in letters + bar)
    print(f'  wordmark: {w:.1f}×{h:.1f} (cap {WORD_CAP:g}), {len(letters)}+{len(bar)} kontur, {nseg} segment')
    return model


def wordmark_body(wm: dict, letters: str = 'currentColor') -> str:
    return (f'<g fill="{letters}" fill-rule="evenodd"><path d="{wm["letters"]}"/></g>'
            f'<g fill="{GOLD_BAR}"><path d="{wm["bar"]}"/></g>')


def wordmark_standalone(wm: dict, letters_color: str) -> str:
    w, h = wm['width'], wm['height']
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:g} {h:g}" width="{w:g}" height="{h:g}" color="{letters_color}">'
            f'<title>ZoʻrNavo</title>{wordmark_body(wm)}</svg>\n')


def write_wordmark_ts(wm: dict) -> None:
    data = dict(viewBox=f'0 0 {wm["width"]:g} {wm["height"]:g}', width=wm['width'], height=wm['height'],
                capTop=wm['capTop'], baseline=wm['baseline'], letters=wm['letters'], bar=wm['bar'], barColor=GOLD_BAR)
    ts = f'''/**
 * ZoʻrNavo yozuvi ("ZOʻRNAVO", tasdiqlangan maxsus harflar) — SVG ma'lumotlari.
 * AVTOMATIK YARATILGAN: `python3 packages/brand/scripts/build-logo-assets.py trace-wordmark`. Qo'lda tahrirlamang.
 * Manba: packages/brand/assets/logo/source/zornavo-wordmark-approved.png (harf shakli o'zgartirilmaydi).
 *
 * Koordinatalar: bosh harf balandligi = 100 birlik (capTop..baseline). `letters` — `currentColor` bilan
 * (oq yoki `#09090b`), `bar` (ʻ) — doim oltin `barColor`. `letters` uchun fill-rule="evenodd".
 */
export interface LogoWordmarkData {{
  viewBox: string;
  width: number;
  height: number;
  capTop: number;
  baseline: number;
  letters: string;
  bar: string;
  barColor: string;
}}

export const zornavoWordmark: LogoWordmarkData = {json.dumps(data, ensure_ascii=False, indent=2)};
'''
    (BRAND / 'src/logo-wordmark.ts').write_text(ts)


def stage_trace_wordmark() -> None:
    print('trace-wordmark: manbadan yozuvni vektorlash')
    wm = trace_wordmark()
    (LOGO / 'wordmark-model.json').write_text(json.dumps(wm))
    write_wordmark_ts(wm)


# ---------------------------------------------------------------------------------------------
# 3-bosqich: wordmark, lockup va platforma fayllari
# ---------------------------------------------------------------------------------------------

def svg_png(svg, size: int, height: int | None = None) -> Image.Image:
    import cairosvg

    data = svg.read_bytes() if isinstance(svg, Path) else svg.encode()
    png = cairosvg.svg2png(bytestring=data, output_width=size, output_height=height or size)
    return Image.open(io.BytesIO(png)).convert('RGBA')


def wordmark_group(wm: dict, cap_px: float, tx: float, cap_top_y: float, letters: str = WHITE) -> tuple[str, float]:
    """Wordmark guruhi: bosh harf balandligi cap_px, chap cheti tx, bosh harf yuqorisi cap_top_y. (xml, eni)."""
    s = cap_px / WORD_CAP
    ty = cap_top_y - wm['capTop'] * s
    return (f'<g transform="translate({tx:.2f} {ty:.2f}) scale({s:.5f})">{wordmark_body(wm, letters)}</g>',
            wm['width'] * s)


def write_wordmarks(model: dict, wm: dict) -> None:
    (LOGO / 'wordmark.svg').write_text(wordmark_standalone(wm, WHITE))
    (LOGO / 'wordmark-dark.svg').write_text(wordmark_standalone(wm, INK))
    # Gorizontal lockup: chapda belgi, o'ngda yozuv; bosh harf ≈ 0.47 belgi balandligi, vertikal markazda.
    x0, y0, x1, y1 = model['bbox']
    mh = y1 - y0
    cap_px = H_CAP * mh
    gap = H_GAP * mh
    defs, body = mark_svg_body(model)
    tx = x1 + gap
    g, w = wordmark_group(wm, cap_px, tx, (y0 + y1) / 2 - cap_px / 2)
    vw = tx + w + x0
    (LOGO / 'lockup-horizontal.svg').write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {y0 - x0} {vw:.0f} {mh + 2 * x0}" width="{vw:.0f}" height="{mh + 2 * x0}">'
        f'<title>ZoʻrNavo</title><defs>{defs}</defs>{body}{g}</svg>\n')
    (LOGO / 'lockup-vertical.svg').write_text(vertical_lockup_svg(model, wm))


def vertical_layout(model: dict, wm: dict, C: int, mark_w: float, word_w: float, gap: float) -> dict:
    x0, y0, x1, y1 = model['bbox']
    bw, bh = x1 - x0, y1 - y0
    k = mark_w * C / bw
    ww = word_w * C
    cap_px = ww / wm['width'] * WORD_CAP
    word_h = wm['height'] / wm['width'] * ww
    top = (C - (bh * k + gap * C + word_h)) / 2
    return dict(k=k, mx=(C - bw * k) / 2 - x0 * k, my=top - y0 * k, mark_cy=top + bh * k / 2,
                cap=cap_px, wx=(C - ww) / 2, wy=top + bh * k + gap * C + wm['capTop'] * cap_px / WORD_CAP)


def vertical_lockup_svg(model: dict, wm: dict, canvas: int = 1024, mark_w: float = 0.56, word_w: float = 0.62,
                        gap: float = 0.07, with_mark: bool = True) -> str:
    """Kvadrat kanvas: tepada belgi (eni mark_w), ostida wordmark (eni word_w), hammasi markazda."""
    C = canvas
    L = vertical_layout(model, wm, C, mark_w, word_w, gap)
    defs, body = mark_svg_body(model)
    g, _ = wordmark_group(wm, L['cap'], L['wx'], L['wy'])
    mark = f'<defs>{defs}</defs><g transform="translate({L["mx"]:.2f} {L["my"]:.2f}) scale({L["k"]:.5f})">{body}</g>' if with_mark else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {C} {C}" width="{C}" height="{C}"><title>ZoʻrNavo</title>'
            f'{mark}{g}</svg>\n')


def raster_vertical_lockup(model: dict, wm: dict, mk: 'Mark', C: int, mark_w: float = 0.56, word_w: float = 0.62,
                           gap: float = 0.07) -> Image.Image:
    """Splash/OG uchun: belgi rastrdan (manbaga eng yaqin), wordmark vektordan."""
    L = vertical_layout(model, wm, C, mark_w, word_w, gap)
    img = mk.place(C, None, width=mark_w, offset=(0.0, L['mark_cy'] / C - 0.5))
    img.alpha_composite(svg_png(vertical_lockup_svg(model, wm, C, mark_w, word_w, gap, with_mark=False), C))
    return img


class Mark:
    """mark.png (shaffof, 1024) asosida joylashtirish; o'lcham — bbox eni yoki markazdan maksimal radius bo'yicha."""

    def __init__(self, model: dict):
        self.img = Image.open(LOGO / 'mark.png').convert('RGBA')
        self.flat = Image.open(LOGO / 'mark-flat-white.png').convert('RGBA')
        self.k = self.img.width / model['size']  # mark.png piksel / kadr birligi
        x0, y0, x1, y1 = model['bbox']
        self.bbox = (x0 * self.k, y0 * self.k, x1 * self.k, y1 * self.k)
        a = np.array(self.img)[..., 3] > 32
        ys, xs = np.nonzero(a)
        c = self.img.width / 2
        self.rmax = float(np.sqrt((xs + 0.5 - c) ** 2 + (ys + 0.5 - c) ** 2).max())

    def place(self, canvas: int, bg, *, width: float | None = None, radius: float | None = None,
              flat: bool = False, offset=(0.0, 0.0)) -> Image.Image:
        src = self.flat if flat else self.img
        bw = self.bbox[2] - self.bbox[0]
        scale = (width * canvas / bw) if width else (radius * canvas / self.rmax)
        side = max(1, round(src.width * scale))
        m = src.resize((side, side), Image.LANCZOS)
        out = Image.new('RGBA', (canvas, canvas), bg if bg else (0, 0, 0, 0))
        pos = (round((canvas - side) / 2 + offset[0] * canvas), round((canvas - side) / 2 + offset[1] * canvas))
        out.alpha_composite(m, pos) if side <= canvas else out.alpha_composite(m.crop((-pos[0], -pos[1], -pos[0] + canvas, -pos[1] + canvas)))
        return out


def rounded(img: Image.Image, radius_frac: float) -> Image.Image:
    from PIL import ImageDraw

    s = 4
    w = img.width
    mask = Image.new('L', (w * s, w * s), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w * s - 1, w * s - 1), radius=radius_frac * w * s, fill=255)
    mask = mask.resize((w, w), Image.LANCZOS)
    out = img.copy()
    out.putalpha(Image.fromarray(np.minimum(np.array(img)[..., 3], np.array(mask))))
    return out


def save(img: Image.Image, path: Path, rgb: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    (img.convert('RGB') if rgb else img).save(path, optimize=True)
    print('  ', path.relative_to(ROOT), f'{img.width}×{img.height}')


# Joylashtirish qoidalari (README.md da ham yozilgan).
ICON_W = 0.62        # iOS / umumiy kvadrat ikonka: belgi eni kanvasning 62%
ADAPTIVE_R = 0.295   # Android adaptive: belgi markazdan 0.295·kanvas radiusli doiradan chiqmaydi (xavfsiz zona 66/108 = 0.3056)
MASKABLE_R = 0.37    # PWA maskable: xavfsiz zona radiusi 0.40
ROUNDED_W = 0.70     # favicon / PWA "any" (qora yumaloq kvadrat ichida)
ROUNDED_R = 0.225
NOTIF_W = 0.86       # bildirishnoma ikonkasi (oq siluet)
H_CAP = 0.47         # gorizontal lockup: yozuvning bosh harf balandligi = 0.47 × belgi balandligi
H_GAP = 0.22         # gorizontal lockup: belgi va yozuv orasidagi masofa = 0.22 × belgi balandligi
# Native splash: faqat belgi (yozuvsiz — Android 12+ ikonka niqobi hech narsani kesmasin, yozuv esa JS intro'da katta
# chiqadi). Belgi markazdan ≤ 0.38·kanvas (1024 da ≈ 389 px) radiusda. expo-splash-screen rasmni `imageWidth` dp
# (SPLASH_DP) kvadratga joylaydi va 288 dp kanvas markaziga qo'yadi; Android 12+ niqobi — 192 dp diametrli doira
# (radius 96 dp), belgi esa 0.38·200 = 76 dp radiusda.
SPLASH_DP = 200          # apps/mobile/app.config.ts → expo-splash-screen `imageWidth` bilan bir xil bo'lishi shart
SPLASH_MARK_R = 0.38
# JS intro (apps/mobile/src/components/brand/AnimatedSplash.tsx): katta yozuv eni ≤ 340 dp.
INTRO_WORD_DP = 340
OG = dict(mark_w=0.5, word_w=0.62, gap=0.075)
AUTH_MARK_PT = 48    # mobil kirish ekranlari lockupi: belgi 48pt (+ wordmark-lg)
EMAIL_LOCKUP_H = 40  # email sarlavhasidagi lockup balandligi (CSS px); PNG @2x. templates.ts dagi o'lcham bilan bir xil


def _subpaths(d: str) -> list[tuple[str, tuple[float, float, float, float]]]:
    """SVG path (faqat absolyut M/L/C/Z) → [(subpath, bbox)]; bbox nazorat nuqtalari bo'yicha (taxminiy, yetarli)."""
    import re

    out = []
    for sp in re.findall(r'M[^M]*', d):
        v = [float(x) for x in re.findall(r'-?\d+(?:\.\d+)?', sp)]
        xs, ys = v[0::2], v[1::2]
        out.append((sp, (min(xs), min(ys), max(xs), max(ys))))
    return out


def wordmark_letter_groups(wm: dict) -> list[str]:
    """`letters` ni harflarga ajratadi (teshiklar o'z harfiga), chapdan o'ngga tartibda: Z O R N A V O."""
    sps = _subpaths(wm['letters'])

    def inside(a, b):  # a bbox b ichidami
        return a[0] >= b[0] - 0.5 and a[1] >= b[1] - 0.5 and a[2] <= b[2] + 0.5 and a[3] <= b[3] + 0.5 and a != b

    outers = [(d, bb) for d, bb in sps if not any(inside(bb, o) for _, o in sps)]
    groups = []
    for d, bb in sorted(outers, key=lambda t: t[1][0]):
        holes = [hd for hd, hb in sps if inside(hb, bb)]
        groups.append(''.join([d, *holes]))
    return groups


def export_splash_intro(model: dict, wm: dict, mk: Mark, mob: Path) -> None:
    """JS intro aktivlari (assets/brand/splash/*) va ularning geometriyasi (splashGeometry.ts).

    - mark{,@2x,@3x}.png — native splash bilan aynan bir xil kompozitsiya (SPLASH_DP kvadrat, belgi SPLASH_MARK_R),
      shuning uchun native splashdan JS ga o'tishda belgi bir pikselga ham siljimaydi;
    - play{,@2x,@3x}.png — Play uchburchagining oq silueti (xuddi shu kanvasda): oltin nur o'tishi uchun;
    - glow.png — yumshoq oltin radial nur (belgi orqasida);
    - letter-1..7{,@2x,@3x}.png va tick{,@2x,@3x}.png — katta yozuv: har bir harf va oltin ʻ alohida
      (harflar ketma-ket chiqadi, ʻ oxirida tushib joyiga o'rnashadi). Kesish to'rtburchaklari 1x pikselda
      butun son, shuning uchun @2x/@3x ham aynan mos keladi.
    """
    print('export: splash intro (apps/mobile/assets/brand/splash)')
    out = mob / 'brand/splash'
    for old in out.glob('*.png'):
        old.unlink()
    # Belgi va Play silueti (kadr birligi → kanvas pikseli; Mark.place bilan bir xil transformatsiya).
    s = model['size']
    gold = model['gold']
    for mult in (1, 2, 3):
        sfx = '' if mult == 1 else f'@{mult}x'
        C = SPLASH_DP * mult
        save(mk.place(C, None, radius=SPLASH_MARK_R), out / f'mark{sfx}.png')
        side = max(1, round(mk.img.width * SPLASH_MARK_R * C / mk.rmax))
        f2c = side / mk.img.width * mk.k
        off = (C - side) / 2
        play = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {C} {C}" width="{C}" height="{C}">'
                f'<defs><clipPath id="c"><rect x="{gold["clipX"]}" y="0" width="{s}" height="{s}"/></clipPath></defs>'
                f'<g transform="translate({off:.3f} {off:.3f}) scale({f2c:.6f})">'
                f'<path clip-path="url(#c)" fill="#ffffff" d="{gold["d"]}"/></g></svg>')
        img = svg_png(play, C)
        save(img, out / f'play{sfx}.png')
        if mult == 1:
            a = np.array(img)[..., 3] > 8
            ys, xs = np.nonzero(a)
            play_box = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]
            m = np.array(mk.place(C, None, radius=SPLASH_MARK_R))[..., 3] > 8
            ys, xs = np.nonzero(m)
            mark_box = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]

    # Oltin nur: gauss, alfa ≤ 0.5, chetida 0; 8-bitli bosqichlar ko'rinmasligi uchun yengil dither.
    G = 512
    yy, xx = np.mgrid[0:G, 0:G] + 0.5
    r = np.hypot(xx - G / 2, yy - G / 2) / (G / 2)
    alpha = 0.5 * np.exp(-(r / 0.42) ** 2) * np.clip(1 - r, 0, 1) ** 0.5
    rng = np.random.default_rng(7)
    a8 = np.clip(alpha * 255 + rng.uniform(-0.5, 0.5, alpha.shape), 0, 255).round().astype(np.uint8)
    gr, gg, gb = (int(GOLD[i:i + 2], 16) for i in (1, 3, 5))
    glow = np.dstack([np.full_like(a8, gr), np.full_like(a8, gg), np.full_like(a8, gb), a8])
    save(Image.fromarray(glow, 'RGBA'), out / 'glow.png')

    # Katta yozuv: 1x kanvas INTRO_WORD_DP × H (wordmark birligi → px: k).
    k1 = INTRO_WORD_DP / wm['width']
    H1 = int(np.ceil(wm['height'] * k1))
    groups = wordmark_letter_groups(wm)
    parts = [(f'letter-{i + 1}', f'<g fill="{WHITE}" fill-rule="evenodd"><path d="{d}"/></g>') for i, d in enumerate(groups)]
    parts.append(('tick', f'<g fill="{GOLD_BAR}"><path d="{wm["bar"]}"/></g>'))
    rects = {}
    for name, body in parts:
        full1 = svg_png(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {INTRO_WORD_DP} {H1}">'
                        f'<g transform="scale({k1:.6f})">{body}</g></svg>', INTRO_WORD_DP, H1)
        ys, xs = np.nonzero(np.array(full1)[..., 3] > 0)
        x0, y0 = max(0, int(xs.min()) - 1), max(0, int(ys.min()) - 1)
        x1, y1 = min(INTRO_WORD_DP, int(xs.max()) + 2), min(H1, int(ys.max()) + 2)
        rects[name] = [x0, y0, x1 - x0, y1 - y0]
        for mult in (1, 2, 3):
            sfx = '' if mult == 1 else f'@{mult}x'
            W, Hh = INTRO_WORD_DP * mult, H1 * mult
            full = svg_png(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {INTRO_WORD_DP} {H1}">'
                           f'<g transform="scale({k1:.6f})">{body}</g></svg>', W, Hh)
            save(full.crop((x0 * mult, y0 * mult, x1 * mult, y1 * mult)), out / f'{name}{sfx}.png')
    print(f'  harflar: {len(groups)} (+ ʻ)')

    def rect_ts(name):
        x, y, w, h = rects[name]
        return f'{{ x: {x}, y: {y}, w: {w}, h: {h}, source: require(\'../../../assets/brand/splash/{name}.png\') }}'

    letters_ts = ',\n    '.join(rect_ts(f'letter-{i + 1}') for i in range(len(groups)))
    ts = f'''/**
 * AVTOMATIK YARATILGAN: `python3 packages/brand/scripts/build-logo-assets.py export`. Qo'lda tahrirlamang.
 * Animatsion splash (AnimatedSplash.tsx) aktivlarining geometriyasi — assets/brand/splash/* bilan birga yaratiladi.
 */
import type {{ ImageSourcePropType }} from 'react-native';

export interface SplashPart {{
  x: number;
  y: number;
  w: number;
  h: number;
  source: ImageSourcePropType;
}}

/** Native splash rasmi tomoni (dp) — app.config.ts dagi expo-splash-screen `imageWidth` bilan bir xil. */
export const SPLASH_IMAGE_DP = {SPLASH_DP};

/** Belgi kanvasi (SPLASH_IMAGE_DP kvadrat, dp): belgi va Play uchburchagining chegaralari [x0, y0, x1, y1]. */
export const splashMark = {{
  source: require('../../../assets/brand/splash/mark.png') as ImageSourcePropType,
  play: require('../../../assets/brand/splash/play.png') as ImageSourcePropType,
  glow: require('../../../assets/brand/splash/glow.png') as ImageSourcePropType,
  markBox: [{', '.join(map(str, mark_box))}] as const,
  playBox: [{', '.join(map(str, play_box))}] as const,
}};

/** Katta yozuv: kanvas {INTRO_WORD_DP}×{H1} (1x px); harflar (chapdan o'ngga) va oltin ʻ — kanvasdagi to'rtburchaklari. */
export const splashWordmark: {{ width: number; height: number; letters: SplashPart[]; tick: SplashPart }} = {{
  width: {INTRO_WORD_DP},
  height: {H1},
  letters: [
    {letters_ts},
  ],
  tick: {rect_ts('tick')},
}};
'''
    gpath = ROOT / 'apps/mobile/src/components/brand/splashGeometry.ts'
    gpath.parent.mkdir(parents=True, exist_ok=True)
    gpath.write_text(ts)
    print('  ', gpath.relative_to(ROOT))


def stage_export() -> None:
    model = json.loads((LOGO / 'mark-model.json').read_text())
    wm = json.loads((LOGO / 'wordmark-model.json').read_text())
    print('export: wordmark va lockup')
    write_wordmarks(model, wm)
    mk = Mark(model)
    black = ICON_BG + (255,)

    print('export: umumiy ikonka')
    icon = mk.place(1024, black, width=ICON_W)
    save(icon, LOGO / 'icon-1024.png', rgb=True)

    print('export: mobil (apps/mobile/assets)')
    mob = ROOT / 'apps/mobile/assets'
    save(icon, mob / 'icon.png', rgb=True)
    save(mk.place(1024, None, radius=ADAPTIVE_R), mob / 'adaptive-icon.png')
    save(mk.place(1024, None, radius=ADAPTIVE_R, flat=True), mob / 'adaptive-icon-monochrome.png')
    save(mk.place(1024, None, radius=SPLASH_MARK_R), mob / 'splash-icon.png')
    save(mk.place(96, None, width=NOTIF_W, flat=True), mob / 'notification-icon.png')
    save(rounded(mk.place(48, black, width=ROUNDED_W), ROUNDED_R), mob / 'favicon.png')
    for mult in (1, 2, 3):  # ilova ichidagi belgi (40pt), RN @2x/@3x qoidasi
        suffix = '' if mult == 1 else f'@{mult}x'
        save(mk.place(40 * mult, None, width=1.0), mob / f'brand/mark{suffix}.png')
    # Bosh sahifa sarlavhasi: belgi (40pt) yonida wordmark, bosh harf balandligi ~19pt (H_CAP).
    import re as _re
    _svg = (LOGO / 'wordmark.svg').read_text()
    _vb = [float(v) for v in _re.search(r'viewBox="([^"]+)"', _svg).group(1).split()]
    for mult in (1, 2, 3):
        suffix = '' if mult == 1 else f'@{mult}x'
        h = 19 * mult
        save(svg_png(LOGO / 'wordmark.svg', round(h * _vb[2] / _vb[3]), h), mob / f'brand/wordmark{suffix}.png')
    # Kirish ekranlari lockupi: belgi 48pt yonida wordmark, bosh harf balandligi round(48 × H_CAP) = 23pt.
    for mult in (1, 2, 3):
        suffix = '' if mult == 1 else f'@{mult}x'
        h = round(AUTH_MARK_PT * H_CAP) * mult
        save(svg_png(LOGO / 'wordmark.svg', round(h * _vb[2] / _vb[3]), h), mob / f'brand/wordmark-lg{suffix}.png')

    export_splash_intro(model, wm, mk, mob)

    print('export: web / studio / admin')
    favicon_src = rounded(mk.place(256, black, width=ROUNDED_W), ROUNDED_R)
    defs, body = mark_svg_body(model)
    x0, y0, x1, y1 = model['bbox']
    side = (x1 - x0) / ROUNDED_W
    vx, vy = (x0 + x1) / 2 - side / 2, (y0 + y1) / 2 - side / 2
    icon_svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vx:.1f} {vy:.1f} {side:.1f} {side:.1f}"><title>ZoʻrNavo</title>'
                f'<defs>{defs}</defs><rect x="{vx:.1f}" y="{vy:.1f}" width="{side:.1f}" height="{side:.1f}" rx="{side * ROUNDED_R:.1f}" fill="#000"/>{body}</svg>\n')
    for app in ('web', 'studio', 'admin'):
        pub = ROOT / 'apps' / app / 'public'
        (pub / 'icon.svg').write_text(icon_svg)
        print('  ', (pub / 'icon.svg').relative_to(ROOT))
        ico = pub / 'favicon.ico'
        favicon_src.save(ico, sizes=[(16, 16), (32, 32), (48, 48)])
        print('  ', ico.relative_to(ROOT), '16/32/48')
    apple = mk.place(180, black, width=ICON_W)
    save(apple, ROOT / 'apps/web/public/icons/apple-touch-icon.png', rgb=True)
    save(apple, ROOT / 'apps/studio/public/apple-touch-icon.png', rgb=True)
    save(apple, ROOT / 'apps/admin/public/apple-touch-icon.png', rgb=True)
    for size in (192, 512):
        save(rounded(mk.place(size, black, width=ROUNDED_W), ROUNDED_R), ROOT / f'apps/web/public/icons/icon-{size}.png')
    save(mk.place(512, black, radius=MASKABLE_R), ROOT / 'apps/web/public/icons/maskable-512.png', rgb=True)
    # OpenGraph (Next.js app-dir konvensiyasi: app/opengraph-image.png).
    og = Image.new('RGBA', (1200, 630), (9, 9, 11, 255))
    lock = raster_vertical_lockup(model, wm, mk, 560, **OG)
    og.alpha_composite(lock, ((1200 - 560) // 2, (630 - 560) // 2))
    save(og, ROOT / 'apps/web/src/app/opengraph-image.png', rgb=True)
    # Email sarlavhasi: gorizontal lockup, #09090b fonda (email klientlari SVG ko'rsatmaydi), @2x — balandlik 2×40 px.
    _lsvg = (LOGO / 'lockup-horizontal.svg').read_text()
    _lvb = [float(v) for v in _re.search(r'viewBox="([^"]+)"', _lsvg).group(1).split()]
    eh = EMAIL_LOCKUP_H * 2
    lock = svg_png(LOGO / 'lockup-horizontal.svg', round(eh * _lvb[2] / _lvb[3]), eh)
    email = Image.new('RGBA', lock.size, (9, 9, 11, 255))
    email.alpha_composite(lock)
    save(email, ROOT / 'apps/web/public/brand/lockup-email@2x.png', rgb=True)


def main() -> None:
    stage = sys.argv[1] if len(sys.argv) > 1 else 'all'
    if stage not in ('all', 'trace', 'trace-wordmark', 'export'):
        sys.exit(f"noma'lum bosqich: {stage} (all | trace | trace-wordmark | export)")
    if stage in ('all', 'trace'):
        stage_trace()
    if stage in ('all', 'trace-wordmark'):
        stage_trace_wordmark()
    if stage in ('all', 'export'):
        stage_export()


if __name__ == '__main__':
    main()
