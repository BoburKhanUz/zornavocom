'use client';

import { dominantColors, type Rgb } from '@zornavo/brand';
import { useEffect, useState } from 'react';
import { coverVariant } from '@/lib/utils/cover-variants';
import { safeUrl } from '@/lib/utils/safe-url';

const cache = new Map<string, Rgb[] | null>();
const SIZE = 24;

/**
 * Muqovaning dominant ranglari: rasm `crossOrigin="anonymous"` bilan kichik (24×24) kanvasga chiziladi va
 * piksellar sanaladi. CDN CORS bermasa (kanvas "ifloslanadi") yoki rasm yuklanmasa — `null`, osmon mashg'ulot
 * palitrasida qoladi. Natija URL bo'yicha keshlanadi.
 */
export function extractCoverColors(src: string): Promise<Rgb[] | null> {
  if (cache.has(src)) return Promise.resolve(cache.get(src) ?? null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const done = (v: Rgb[] | null) => {
      cache.set(src, v);
      resolve(v);
    };
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = SIZE;
        c.height = SIZE;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (!ctx) return done(null);
        ctx.drawImage(img, 0, 0, SIZE, SIZE);
        const colors = dominantColors(ctx.getImageData(0, 0, SIZE, SIZE).data);
        done(colors.length ? colors : null);
      } catch {
        done(null); // CORS — kanvas ifloslangan
      }
    };
    const small = coverVariant(src, 300);
    let full = !small;
    img.onerror = () => {
      if (full) return done(null);
      full = true; // kichik nusxa yo'q — asl rasm
      img.src = src;
    };
    img.src = small ?? src;
  });
}

export function useCoverPalette(src: string | null | undefined): Rgb[] | null {
  const url = safeUrl(src);
  const [colors, setColors] = useState<Rgb[] | null>(() => (url ? (cache.get(url) ?? null) : null));
  useEffect(() => {
    if (!url) return setColors(null);
    let alive = true;
    void extractCoverColors(url).then((c) => alive && setColors(c));
    return () => {
      alive = false;
    };
  }, [url]);
  return colors;
}
