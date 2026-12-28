import { isAppStoreUrl, type AppPromo, type AppStorePlatform } from '@zornavo/shared';

export const PROMO_SNOOZE_KEY = 'zv-app-promo-snooze';
export const PROMO_PLAYS_KEY = 'zv-app-promo-plays';

/** Bu sahifalarda oyna chiqmaydi: to'lov, klip ko'rish va huquqiy matnlar bo'linmasin. */
const NO_SHEET =
  /^\/(premium|video|presale|settings|support|privacy|terms|cookies|copyright)(\/|$)/;

export type PromoView = 'none' | 'strip' | 'sheet';

export function storeUrlFor(promo: AppPromo, os: AppStorePlatform | null): string | null {
  if (!os) return null;
  const url = os === 'ios' ? promo.iosUrl : promo.androidUrl;
  return url && isAppStoreUrl(os, url) ? url : null;
}

/**
 * Sof qaror: telefon + do'kon havolasi bo'lsa ko'rsatiladi. Oyna — faqat musiqa ijro etilmayotganda, yetarlicha
 * qo'shiq tinglangandan keyin; aks holda chiziq. O'rnatilgan PWA'da va yopilgandan keyin (muddat ichida) — hech narsa.
 */
export function promoView(o: {
  promo: AppPromo;
  os: AppStorePlatform | null;
  standalone: boolean;
  snoozedUntil: number;
  now: number;
  plays: number;
  playing: boolean;
  pathname: string;
}): PromoView {
  if (o.standalone || o.now < o.snoozedUntil || !storeUrlFor(o.promo, o.os)) return 'none';
  if (
    o.promo.sheet &&
    !o.playing &&
    o.plays >= o.promo.sheetAfterPlays &&
    !NO_SHEET.test(o.pathname)
  )
    return 'sheet';
  return o.promo.strip ? 'strip' : 'none';
}

export function readNumber(key: string): number {
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** Saqlab bo'lmasa `false` — chaqiruvchi shu sessiyada qayta ko'rsatmaydi. */
export function writeNumber(key: string, n: number): boolean {
  try {
    localStorage.setItem(key, String(n));
    return true;
  } catch {
    return false;
  }
}
