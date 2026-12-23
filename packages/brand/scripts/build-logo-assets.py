#!/usr/bin/env python3
"""ZoʻrNavo logotip aktivlarini tasdiqlangan manbadan qayta yaratadi.

Manba: packages/brand/assets/logo/source/zornavo-logo-approved.png (mahsulot egasi tasdiqlagan, 1254×1254,
qora fonda oq lenta "Z" + oltin "Play"). Belgi shakli O'ZGARTIRILMAYDI — skript faqat uni fondan ajratadi,
vektorga o'giradi va platformalar uchun o'lchamlarga joylaydi.

Bosqichlar:
  1. trace  — manbadan `mark.png` (shaffof fon), `mark.svg` (vektor), tekis siluetlar va
              `packages/brand/src/logo-mark.ts` (React komponentlari uchun SVG ma'lumotlari).
  2. export — `mark.png` / `mark.svg` / Inter ExtraBold'dan wordmark, lockup va barcha platforma fayllari
              (mobil ikonkalar, splash, bildirishnoma, favicon, PWA, OpenGraph).

Ishga tushirish (repo ildizidan):
  pip install -r packages/brand/scripts/requirements.txt
  python3 packages/brand/scripts/build-logo-assets.py          # ikkala bosqich
  python3 packages/brand/scripts/build-logo-assets.py export   # faqat platforma fayllari

Shrift: `INTER_FONT` muhit o'zgaruvchisi yoki node_modules dagi @expo-google-fonts/inter (Inter 800 ExtraBold).
"""
from __future__ import annotations

import glob
import io
import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parents[3]
BRAND = ROOT / 'packages/brand'
LOGO = BRAND / 'assets/logo'
SOURCE = LOGO / 'source/zornavo-logo-approved.png'

GOLD = '#facc15'
WHITE = '#ffffff'
INK = '#09090b'  # brend foni (colors.bg.primary)
ICON_BG = (0, 0, 0)  # tasdiqlangan ikonka foni — sof qora (manbadagidek)
WORD = ('Zo', 'ʻ', 'rNavo')  # ʻ = U+02BB (o'zbek lotin yozuvidagi to'g'ri belgi), oltin rangda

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
# 2-bosqich: wordmark va platforma fayllari
# ---------------------------------------------------------------------------------------------

def svg_png(svg, size: int, height: int | None = None) -> Image.Image:
    import cairosvg

    data = svg.read_bytes() if isinstance(svg, Path) else svg.encode()
    png = cairosvg.svg2png(bytestring=data, output_width=size, output_height=height or size)
    return Image.open(io.BytesIO(png)).convert('RGBA')


def find_font() -> str:
    env = os.environ.get('INTER_FONT')
    if env:
        return env
    hits = glob.glob(str(ROOT / 'node_modules/.pnpm/@expo-google-fonts+inter@*/node_modules/@expo-google-fonts/inter/800ExtraBold/Inter_800ExtraBold.ttf'))
    if not hits:
        sys.exit('Inter 800 ExtraBold topilmadi: `pnpm install` qiling yoki INTER_FONT=/yo‘l/Inter-ExtraBold.ttf bering')
    return sorted(hits)[-1]


def wordmark_paths(tracking: float = -0.02):
    """'ZoʻrNavo' — Inter 800 konturlari (harfbuzz bilan kerning). Natija: [(d, is_accent)], width, ascent metrics (em=1000)."""
    import uharfbuzz as hb
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    from fontTools.ttLib import TTFont

    path = find_font()
    font = TTFont(path)
    upem = font['head'].unitsPerEm
    k = 1000 / upem
    blob = hb.Blob.from_file_path(path)
    hbfont = hb.Font(hb.Face(blob))
    text = ''.join(WORD)
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    hb.shape(hbfont, buf, {'kern': True, 'liga': True})
    gs = font.getGlyphSet()
    order = font.getGlyphOrder()
    accent_cluster = len(WORD[0])
    x = 0.0
    out = []
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        name = order[info.codepoint]
        pen = SVGPathPen(gs, ntos=lambda v: (f'{v:.1f}').rstrip('0').rstrip('.'))
        tp = TransformPen(pen, (k, 0, 0, -k, (x + pos.x_offset) * k, -pos.y_offset * k))
        gs[name].draw(tp)
        out.append((pen.getCommands(), info.cluster == accent_cluster))
        x += pos.x_advance + tracking * upem
    x -= tracking * upem
    os2 = font['OS/2']
    return out, x * k, os2.sCapHeight * k


def wordmark_svg_group(scale: float, tx: float, ty: float, text_color: str = WHITE) -> tuple[str, float, float]:
    """Wordmark guruhini qaytaradi (bazaviy chiziq ty da). (xml, width, capHeight) — px da."""
    paths, width, cap = wordmark_paths()
    parts = [f'<g transform="translate({tx:.2f} {ty:.2f}) scale({scale:.5f})">']
    for d, accent in paths:
        if d:
            parts.append(f'<path fill="{GOLD if accent else text_color}" d="{d}"/>')
    parts.append('</g>')
    return ''.join(parts), width * scale, cap * scale


def write_wordmarks(model: dict) -> None:
    # Wordmark: bosh harf balandligi 100 px.
    _, width, cap = wordmark_paths()
    sc = 100 / cap
    pad = 4
    g, w, c = wordmark_svg_group(sc, pad, 100 + pad)
    # Pastki qism (descender yo'q, lekin "ʻ" yuqoriga chiqadi) — balandlik zaxirasi bilan.
    H = 100 + 2 * pad
    (LOGO / 'wordmark.svg').write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w + 2 * pad:.0f} {H}" width="{w + 2 * pad:.0f}" height="{H}">'
        f'<title>ZoʻrNavo</title>{g}</svg>\n')
    # Gorizontal lockup: belgi balandligi 1.0, bosh harf ≈ 0.42 belgi balandligi.
    s = model['size']
    x0, y0, x1, y1 = model['bbox']
    mh = y1 - y0
    cap_px = 0.42 * mh
    sc = cap_px / cap
    gap = 0.22 * mh
    defs, body = mark_svg_body(model)
    tx = x1 + gap
    ty = (y0 + y1) / 2 + cap_px / 2
    g, w, _ = wordmark_svg_group(sc, tx, ty)
    vw = tx + w + x0
    (LOGO / 'lockup-horizontal.svg').write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {y0 - x0} {vw:.0f} {mh + 2 * x0}" width="{vw:.0f}" height="{mh + 2 * x0}">'
        f'<title>ZoʻrNavo</title><defs>{defs}</defs>{body}{g}</svg>\n')
    # Vertikal lockup (splash, OG): belgi ustida, ostida wordmark.
    (LOGO / 'lockup-vertical.svg').write_text(vertical_lockup_svg(model))


def vertical_layout(model: dict, C: int, mark_w: float, word_w: float, gap: float) -> dict:
    x0, y0, x1, y1 = model['bbox']
    bw, bh = x1 - x0, y1 - y0
    k = mark_w * C / bw
    _, ww, cap = wordmark_paths()
    wsc = word_w * C / ww
    cap_px = cap * wsc
    top = (C - (bh * k + gap * C + cap_px)) / 2
    return dict(k=k, mx=(C - bw * k) / 2 - x0 * k, my=top - y0 * k, mark_cy=top + bh * k / 2,
                wsc=wsc, wx=(C - ww * wsc) / 2, wy=top + bh * k + gap * C + cap_px)


def vertical_lockup_svg(model: dict, canvas: int = 1024, mark_w: float = 0.56, word_w: float = 0.62,
                        gap: float = 0.07, with_mark: bool = True) -> str:
    """Kvadrat kanvas: tepada belgi (eni mark_w), ostida wordmark (eni word_w), hammasi markazda."""
    C = canvas
    L = vertical_layout(model, C, mark_w, word_w, gap)
    defs, body = mark_svg_body(model)
    g, _, _ = wordmark_svg_group(L['wsc'], L['wx'], L['wy'])
    mark = f'<defs>{defs}</defs><g transform="translate({L["mx"]:.2f} {L["my"]:.2f}) scale({L["k"]:.5f})">{body}</g>' if with_mark else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {C} {C}" width="{C}" height="{C}"><title>ZoʻrNavo</title>'
            f'{mark}{g}</svg>\n')


def raster_vertical_lockup(model: dict, mk: 'Mark', C: int, mark_w: float = 0.56, word_w: float = 0.62,
                           gap: float = 0.07) -> Image.Image:
    """Splash/OG uchun: belgi rastrdan (manbaga eng yaqin), wordmark vektordan."""
    L = vertical_layout(model, C, mark_w, word_w, gap)
    img = mk.place(C, None, width=mark_w, offset=(0.0, L['mark_cy'] / C - 0.5))
    img.alpha_composite(svg_png(vertical_lockup_svg(model, C, mark_w, word_w, gap, with_mark=False), C))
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


def stage_export() -> None:
    model = json.loads((LOGO / 'mark-model.json').read_text())
    print('export: wordmark va lockup')
    write_wordmarks(model)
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
    save(raster_vertical_lockup(model, mk, 1024, mark_w=0.46, word_w=0.5, gap=0.06), mob / 'splash-icon.png')
    save(mk.place(96, None, width=NOTIF_W, flat=True), mob / 'notification-icon.png')
    save(rounded(mk.place(48, black, width=ROUNDED_W), ROUNDED_R), mob / 'favicon.png')
    for mult in (1, 2, 3):  # ilova ichidagi belgi (40pt), RN @2x/@3x qoidasi
        suffix = '' if mult == 1 else f'@{mult}x'
        save(mk.place(40 * mult, None, width=1.0), mob / f'brand/mark{suffix}.png')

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
    lock = raster_vertical_lockup(model, mk, 560, 0.5, 0.62, 0.075)
    og.alpha_composite(lock, ((1200 - 560) // 2, (630 - 560) // 2))
    save(og, ROOT / 'apps/web/src/app/opengraph-image.png', rgb=True)


def main() -> None:
    stage = sys.argv[1] if len(sys.argv) > 1 else 'all'
    if stage in ('all', 'trace'):
        stage_trace()
    if stage in ('all', 'export'):
        stage_export()


if __name__ == '__main__':
    main()
