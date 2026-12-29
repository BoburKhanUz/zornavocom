'use client';

import { useEffect, useState } from 'react';
import { coverVariant } from '@/lib/utils/cover-variants';
import { safeUrl } from '@/lib/utils/safe-url';

const cache = new Map<string, string>();

/**
 * Muqovadan asosiy rangni oladi (album/artist sahifalari foni uchun).
 * Rasm boshqa domendan bo'lsa CDN CORS ruxsat berishi kerak; aks holda zaxira rang qaytadi.
 */
export function useDominantColor(url: string | null | undefined, fallback = '#3f3f46'): string {
  const src = safeUrl(url);
  const [color, setColor] = useState(() => (src && cache.get(src)) || fallback);

  useEffect(() => {
    if (!src) return;
    const cached = cache.get(src);
    if (cached) {
      setColor(cached);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        let r = 0,
          g = 0,
          b = 0,
          w = 0;
        for (let i = 0; i < data.length; i += 4) {
          const R = data[i]!,
            G = data[i + 1]!,
            B = data[i + 2]!;
          const max = Math.max(R, G, B),
            min = Math.min(R, G, B);
          // to'yingan ranglarga ko'proq og'irlik
          const weight = 1 + ((max - min) / 255) * 4;
          r += R * weight;
          g += G * weight;
          b += B * weight;
          w += weight;
        }
        // Matn o'qilishi uchun biroz to'qroq
        const k = 0.72;
        const out = `rgb(${Math.round((r / w) * k)} ${Math.round((g / w) * k)} ${Math.round((b / w) * k)})`;
        cache.set(src, out);
        if (!cancelled) setColor(out);
      } catch {
        /* CORS — zaxira rang qoladi */
      }
    };
    // Rang uchun kichik nusxa yetarli; u bo'lmasa — asl rasm.
    const small = coverVariant(src, 300);
    let full = !small;
    img.onerror = () => {
      if (full) return;
      full = true;
      img.src = src;
    };
    img.src = small ?? src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  return color;
}
