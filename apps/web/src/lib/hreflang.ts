import { LOCALES, type Locale } from '@zornavo/shared';

/**
 * Ko'p tilli SEO (hreflang). Til odatda cookie'da (`NEXT_LOCALE`) saqlanadi va URL'da yo'q — qidiruv robotlari
 * cookie saqlamaydi, shuning uchun har til uchun indekslanadigan manzil `?lang=` so'rov parametri bilan beriladi
 * (docs/DECISIONS.md, 2026-12-25). Parametrsiz manzil — `x-default` (til cookie/Accept-Language bo'yicha tanlanadi).
 */
export const LANG_PARAM = 'lang';

/** Middleware `?lang=` ni tekshirib, so'rov sarlavhasiga yozadi (klient yuborgan qiymat o'chiriladi). */
export const LANG_HEADER = 'x-zornavo-lang';

/** Ilova tili → hreflang kodi (va `?lang=` qiymati). O'zbek lotin — asosiy til, qisqa `uz`. */
export const HREFLANG: Record<Locale, string> = {
  'uz-Latn': 'uz',
  'uz-Cyrl': 'uz-Cyrl',
  ru: 'ru',
  en: 'en',
};

/** `?lang=` qiymatini ilova tiliga aylantirish (katta-kichik harf farqsiz; `uz-Latn` ham qabul qilinadi). */
export function parseLangParam(value: string | null | undefined): Locale | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (v === 'uz' || v === 'uz-latn') return 'uz-Latn';
  if (v === 'uz-cyrl') return 'uz-Cyrl';
  if (v === 'ru') return 'ru';
  if (v === 'en') return 'en';
  return null;
}

/** Sahifa yo'lining berilgan tildagi manzili; `null` — parametrsiz (`x-default`). Mavjud so'rov parametrlari saqlanadi. */
export function localizedPath(path: string, locale: Locale | null): string {
  const [base = '/', query = ''] = path.split('?', 2);
  const params = new URLSearchParams(query);
  params.delete(LANG_PARAM);
  if (locale) params.set(LANG_PARAM, HREFLANG[locale]);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

/** `alternates.languages`: 4 til + `x-default`. `origin` berilsa — mutlaq URL'lar (sitemap uchun). */
export function alternateLanguages(path: string, origin = ''): Record<string, string> {
  const site = origin.replace(/\/+$/, '');
  const abs = (p: string) => (site ? `${site}${p === '/' ? '' : p}` : p);
  const out: Record<string, string> = {};
  for (const locale of LOCALES) out[HREFLANG[locale]] = abs(localizedPath(path, locale));
  out['x-default'] = abs(localizedPath(path, null));
  return out;
}
