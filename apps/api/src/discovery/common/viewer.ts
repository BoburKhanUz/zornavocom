import type { FastifyRequest } from 'fastify';
import { DEVICE_PLATFORMS, LOCALES, type DevicePlatform, type Locale } from '@zornavo/shared';
import { isTrustedProxy } from '../../common/http/request-meta';
import { parseCidrs } from '../../config/env.schema';

/** So'rov kim uchun: shaxsiylashtirish, til, explicit filtri va hudud (reliz cheklovlari). */
export interface Viewer {
  userId?: string;
  locale: Locale;
  hideExplicit: boolean;
  /** ISO 3166-1 alpha-2, doim aniqlangan (yo'q bo'lsa `default_territory` sozlamasi). */
  country: string;
  platform?: DevicePlatform;
}

/** `Accept-Language` dan qo'llab-quvvatlanadigan tilni tanlaydi (q-qiymatlar tartibida). */
export function localeFromAcceptLanguage(header: string | string[] | undefined): Locale | null {
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) return null;
  const parts = raw
    .split(',')
    .slice(0, 10)
    .map((p) => {
      const [tag, ...params] = p.trim().split(';');
      const q = params.map((x) => x.trim()).find((x) => x.startsWith('q='));
      return { tag: tag.trim().toLowerCase(), q: q ? Number(q.slice(2)) || 0 : 1 };
    })
    .sort((a, b) => b.q - a.q);
  for (const { tag } of parts) {
    const exact = LOCALES.find((l) => l.toLowerCase() === tag);
    if (exact) return exact;
    if (tag === 'uz-cyrl-uz' || tag.startsWith('uz-cyrl')) return 'uz-Cyrl';
    if (tag.startsWith('uz')) return 'uz-Latn';
    if (tag.startsWith('ru')) return 'ru';
    if (tag.startsWith('en')) return 'en';
  }
  return null;
}

let cachedCidrs: { key: string; list: ReturnType<typeof parseCidrs> } | null = null;

/**
 * Mamlakat kodi: `CF-IPCountry` faqat ishonchli proksi (TRUST_PROXY + TRUSTED_PROXY_CIDRS) orqali kelganda —
 * aks holda soxtalashtirilgan sarlavha bilan hudud cheklovini chetlab o'tish mumkin bo'lardi.
 */
export function countryFromRequest(
  req: FastifyRequest,
  trustProxy: boolean,
  trustedCidrs: readonly string[],
): string | null {
  if (!trustProxy) return null;
  if (trustedCidrs.length) {
    const key = trustedCidrs.join(',');
    if (cachedCidrs?.key !== key) cachedCidrs = { key, list: parseCidrs(trustedCidrs) };
    if (!isTrustedProxy(req.socket?.remoteAddress, cachedCidrs.list)) return null;
  }
  const h = req.headers['cf-ipcountry'];
  const v = typeof h === 'string' ? h.trim().toUpperCase() : '';
  // XX — noma'lum, T1 — Tor (Cloudflare).
  return /^[A-Z]{2}$/.test(v) && v !== 'XX' && v !== 'T1' ? v : null;
}

export function platformFromRequest(
  req: FastifyRequest,
  queryValue?: string,
): DevicePlatform | undefined {
  const raw = queryValue ?? req.headers['x-client-platform'];
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return (DEVICE_PLATFORMS as readonly string[]).includes(v) ? (v as DevicePlatform) : undefined;
}
