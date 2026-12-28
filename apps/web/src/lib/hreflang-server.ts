import type { Locale } from '@zornavo/shared';
import { headers } from 'next/headers';
import { isGuestOpenPath } from './guest-access';
import { guestAccessWebOpen } from './guest-access-server';
import { LANG_HEADER, alternateLanguages, localizedPath, parseLangParam } from './hreflang';

/** Joriy so'rovdagi `?lang=` tili (bo'lmasa `null` — cookie/Accept-Language bo'yicha). */
export async function requestLangOverride(): Promise<Locale | null> {
  try {
    return parseLangParam((await headers()).get(LANG_HEADER));
  } catch {
    return null; // so'rov kontekstidan tashqarida (build vaqtida statik render)
  }
}

/** "Faqat akkaunt bilan" rejimida mehmon `/login` ga yo'naltiriladigan sahifa. */
async function closedForGuests(path: string): Promise<boolean> {
  if (isGuestOpenPath(path.split('?', 1)[0] ?? '/')) return false;
  return !(await guestAccessWebOpen());
}

export type PageAlternates = { canonical: string; languages?: Record<string, string> };

/**
 * Ommaviy sahifa uchun `alternates`: o'z-o'ziga canonical (`?lang=` bilan ochilgan bo'lsa — shu til manzili)
 * va hreflang (4 til + x-default). Mehmonlarga yopiq rejimda sahifa `noindex` — faqat canonical qoladi.
 */
export async function localeAlternates(path: string): Promise<PageAlternates> {
  const canonical = localizedPath(path, await requestLangOverride());
  if (await closedForGuests(path)) return { canonical };
  return { canonical, languages: alternateLanguages(path) };
}
