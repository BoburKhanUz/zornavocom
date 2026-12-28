/**
 * "Ilovani yuklab oling" taklifi (`settings.app_promo`): sayt telefonda do'kon havolasini ko'rsatadi.
 * Ikki ko'rinish alohida yoqiladi: tepadagi chiziq (`strip`) va to'liq taklif oynasi (`sheet`).
 */
import { z } from 'zod';

export type AppStorePlatform = 'ios' | 'android';

/** Faqat rasmiy do'kondagi ilova sahifasi: boshqa manzil (soxta ilova, fishing) sozlamaga kiritilmaydi. */
export function isAppStoreUrl(platform: AppStorePlatform, value: string): boolean {
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  return platform === 'ios'
    ? u.hostname === 'apps.apple.com' && /\/id\d+\/?$/.test(u.pathname)
    : u.hostname === 'play.google.com' &&
        u.pathname === '/store/apps/details' &&
        /^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/.test(u.searchParams.get('id') ?? '');
}

/** Bo'sh — havola yo'q (shu platformada taklif chiqmaydi). */
const storeUrl = (p: AppStorePlatform) =>
  z
    .string()
    .trim()
    .max(300)
    .refine((v) => v === '' || isAppStoreUrl(p, v), { message: 'STORE_URL_INVALID' });

export const appPromoSchema = z.object({
  iosUrl: storeUrl('ios'),
  androidUrl: storeUrl('android'),
  /** Tepadagi oltin chiziq. */
  strip: z.boolean(),
  /** To'liq taklif oynasi. */
  sheet: z.boolean(),
  /** Oyna shuncha qo'shiq tinglangandan keyin chiqadi. */
  sheetAfterPlays: z.number().int().min(1).max(50),
  /** Yopilsa, shuncha kun qayta chiqmaydi. */
  snoozeDays: z.number().int().min(1).max(365),
});
export type AppPromo = z.infer<typeof appPromoSchema>;

export const APP_PROMO_DEFAULT: AppPromo = {
  iosUrl: '',
  androidUrl: '',
  strip: true,
  sheet: true,
  sheetAfterPlays: 3,
  snoozeDays: 14,
};
