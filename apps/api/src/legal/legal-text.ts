import { LOCALES, type Locale } from '@zornavo/shared';
import { latinToCyrillic } from '../search/transliterate';

/** So'z sifatida o'girilmaydigan nomlar (brend, texnologiya, qonun qisqartmalari). */
const KEEP_WORDS = new Set([
  'ZoʻrNavo',
  'Zornavo',
  'Premium',
  'Google',
  'Telegram',
  'Apple',
  'iOS',
  'Android',
  'App',
  'Store',
  'Play',
  'Sign',
  'in',
  'with',
  'SMS',
  'OTP',
  'Email',
  'email',
  'E-IMZO',
  'IMZO',
  'PDF',
  'HLS',
  'FLAC',
  'Lossless',
  'Payme',
  'Click',
  'Uzum',
  'Octo',
  'Cloudflare',
  'R2',
  'S3',
  'CDN',
  'Sentry',
  'Expo',
  'Duo',
  'IP',
  'URL',
  'ID',
  'API',
  'DPO',
  'ISRC',
  'UPC',
  'DDEX',
  'DMCA',
  'GDPR',
  'cookie',
  'cookies',
  'Cookie',
  'Face-ID',
  'Meta',
  'TikTok',
  'YouTube',
  'Instagram',
]);

/**
 * Markdown'ni lotindan kirillga o'girish: tuzilma saqlanadi — kod (`...`), havola manzillari `](...)`,
 * URL/email, `{...}` va saqlanadigan nomlar o'zgarmaydi. Natija baribir xom HTML'siz render qilinadi.
 */
export function transliterateMarkdown(md: string): string {
  // Himoyalangan bo'laklar: inline kod, havola manzili, avtomatik havola, URL, email, domen.
  const protectedRe =
    /(`[^`\n]*`)|(\]\([^)\s]*\))|(<[^>\s]+>)|(https?:\/\/[^\s)]+)|([\w.+-]+@[\w-]+(?:\.[\w-]+)+)|(\b[\w-]+\.(?:com|uz|ru|org|net|io)\b(?:\/[^\s)]*)?)/g;
  let out = '';
  let last = 0;
  for (const m of md.matchAll(protectedRe)) {
    out += translitPlain(md.slice(last, m.index));
    out += m[0];
    last = m.index + m[0].length;
  }
  return out + translitPlain(md.slice(last));
}

function translitPlain(s: string): string {
  if (!s) return s;
  // So'zlar bo'yicha: saqlanadigan nomlar o'zgarmaydi; qolgan qism o'zbek imlosi bo'yicha.
  return s.replace(/[A-Za-z][A-Za-z'ʻʼ‘’-]*/g, (w) => {
    if (KEEP_WORDS.has(w)) return w;
    // Brend + qo'shimcha ("ZoʻrNavo'ga", "ZoʻrNavoning"): brend lotincha qoladi, faqat qo'shimcha o'giriladi.
    const brand = /^(ZoʻrNavo)(['ʼ‘’]?)([a-z]{1,8})$/.exec(w);
    if (brand) return brand[1] + brand[2] + latinToCyrillic(brand[3]);
    return latinToCyrillic(w);
  });
}

export type LegalFallback = 'none' | 'transliterated' | 'other_locale';

/** Tanlash tartibi: so'ralgan til → (uz-Cyrl: uz-Latn transliteratsiya) → en: ru, uz-Latn → ru: uz-Latn → istalgani. */
const ORDER: Record<Locale, Locale[]> = {
  'uz-Latn': ['uz-Latn', 'ru', 'en', 'uz-Cyrl'],
  'uz-Cyrl': ['uz-Cyrl', 'uz-Latn', 'ru', 'en'],
  ru: ['ru', 'uz-Latn', 'en', 'uz-Cyrl'],
  en: ['en', 'ru', 'uz-Latn', 'uz-Cyrl'],
};

export function pickLocalizedText<T extends { locale: string; body: string }>(
  texts: readonly T[],
  requested: Locale,
): { text: T; body: string; locale: Locale; fallback: LegalFallback } | null {
  const byLocale = new Map(texts.filter((t) => t.body.trim()).map((t) => [t.locale, t]));
  for (const l of ORDER[requested]) {
    const t = byLocale.get(l);
    if (!t) continue;
    if (l === requested) return { text: t, body: t.body, locale: l, fallback: 'none' };
    if (requested === 'uz-Cyrl' && l === 'uz-Latn')
      return {
        text: t,
        body: transliterateMarkdown(t.body),
        locale: 'uz-Cyrl',
        fallback: 'transliterated',
      };
    return { text: t, body: t.body, locale: l, fallback: 'other_locale' };
  }
  return null;
}

export const asLocale = (v: unknown): Locale | null =>
  typeof v === 'string' && (LOCALES as readonly string[]).includes(v) ? (v as Locale) : null;

/** Accept-Language → Zornavo tili (web/mobil cookie bo'lmasa). */
export function localeFromHeader(header: string | undefined): Locale {
  const h = (header ?? '').toLowerCase();
  for (const part of h.split(',')) {
    const tag = part.trim().split(';')[0] ?? '';
    if (tag === 'uz-latn' || tag === 'uz-cyrl') return tag === 'uz-cyrl' ? 'uz-Cyrl' : 'uz-Latn';
    if (tag.startsWith('uz')) return 'uz-Latn';
    if (tag.startsWith('ru')) return 'ru';
    if (tag.startsWith('en')) return 'en';
  }
  return 'uz-Latn';
}

/** SEO tavsifi: birinchi oddiy paragraf (sarlavha, iqtibos, jadval emas), Markdown belgilarisiz, ≤ 160 belgi. */
export function seoDescription(md: string): string | null {
  for (const block of md.split(/\n\s*\n/)) {
    const b = block.trim();
    if (!b || /^(#|>|\||[-*+] |\d+\.\s|```)/.test(b)) continue;
    const plain = b
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[*_`~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (plain.length < 40) continue;
    return plain.length > 160 ? `${plain.slice(0, 157).replace(/\s+\S*$/, '')}…` : plain;
  }
  return null;
}
