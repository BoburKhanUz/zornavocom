import { backdropColor, dominantColors, type Rgb } from '@zornavo/brand';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { blurhashPixels } from './blurhash';
import { getCoverColor, hasCoverColor, registerCoverColor } from './coverColor';
import { logger } from './logger';

/** Muqovaning kichik (300 px) nusxasi — worker qo'yadi (web `cover-variants.ts` bilan bir xil manzil). */
const DISPLAY_RE = /^(https?:\/\/[^?#]+\/img\/[^/?#]+\/[^/?#]+)\/display\.jpg$/;
export const smallCover = (url: string): string => {
  const base = DISPLAY_RE.exec(url)?.[1];
  return base ? `${base}/300.webp` : url;
};

async function pixelsOf(url: string): Promise<ArrayLike<number> | null> {
  if (Platform.OS !== 'web') {
    const hash = await Image.generateBlurhashAsync(url, [6, 6]);
    return hash ? blurhashPixels(hash) : null;
  }
  const img = document.createElement('img');
  img.crossOrigin = 'anonymous';
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 24;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, 24, 24);
  return ctx.getImageData(0, 0, 24, 24).data;
}

const MAX = 200;
const cache = new Map<string, Promise<Rgb[] | null>>();
const ready = new Map<string, Rgb[] | null>();

/** Muqovaning 1–3 haqiqiy rangi (bir marta hisoblanadi). Olib bo'lmasa — `null`. */
export function loadCoverPalette(url: string): Promise<Rgb[] | null> {
  const hit = cache.get(url);
  if (hit) return hit;
  const small = smallCover(url);
  const job = pixelsOf(small)
    .catch((e) => {
      if (small === url) throw e;
      return pixelsOf(url); // kichik nusxa yo'q
    })
    .then((px) => {
      const colors = px ? dominantColors(px) : [];
      return colors.length ? colors : null;
    })
    .catch((e: unknown) => {
      logger.debug('cover palette unavailable', e);
      cache.delete(url); // internet qaytganda yana urinish mumkin
      return null;
    })
    .then((colors) => {
      if (colors && !hasCoverColor(url)) registerCoverColor(url, backdropColor(colors[0]!));
      if (ready.size >= MAX) {
        const old = ready.keys().next().value!;
        ready.delete(old);
        cache.delete(old);
      }
      ready.set(url, colors);
      return colors;
    });
  cache.set(url, job);
  return job;
}

/**
 * Joriy muqova ranglari: `color` — fon uchun, `palette` — chiziqlar uchun. `settled: false` — hali hisoblanmoqda (oldingi
 * fon saqlanib turadi). Faqat bitta katta muqovali joylarda ishlatiladi, ro'yxat qatorlarida emas.
 */
export function useCoverPalette(url: string | null | undefined): {
  color: string;
  palette: Rgb[] | null;
  settled: boolean;
} {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!url || ready.get(url)) return;
    let alive = true;
    void loadCoverPalette(url).then(() => alive && bump((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [url]);
  return {
    color: getCoverColor(url),
    palette: (url && ready.get(url)) || null,
    settled: !url || ready.has(url) || hasCoverColor(url),
  };
}
