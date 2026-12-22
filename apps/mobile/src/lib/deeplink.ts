/**
 * Deep link / universal link tekshiruvi. Faqat zornavo.com hostlari va `zornavo://` sxemasi,
 * faqat ma'lum marshrutlar va to'g'ri formatdagi ID'lar qabul qilinadi. Qolgani bosh sahifaga.
 */
export const ALLOWED_HOSTS = ['zornavo.com', 'www.zornavo.com'] as const;
export const APP_SCHEME = 'zornavo';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const ROUTES: RegExp[] = [
  /^\/$/,
  /^\/search$/,
  /^\/library$/,
  /^\/profile$/,
  /^\/login$/,
  new RegExp(`^/(track|album|artist)/${UUID}$`),
  new RegExp(`^/playlist/(${UUID}|liked)$`),
  new RegExp(`^/collection/${UUID}$`),
];

/** Kirish yo'lini tekshiradi; xavfsiz ichki yo'l yoki `null` (rad etildi) qaytaradi. */
export function validateDeepLink(input: string): string | null {
  let path: string;
  const raw = input.trim();
  if (!raw) return null;
  // Boshqaruv belgilari (tab, qator ko'chirish — URL parserlari ularni jim olib tashlaydi) va `\` — rad.
  if (/[\u0000-\u001f\u007f-\u009f\\]/.test(raw)) return null;

  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return null;
    }
    const protocol = url.protocol.toLowerCase();
    if (protocol === 'https:') {
      if (!(ALLOWED_HOSTS as readonly string[]).includes(url.hostname.toLowerCase())) return null;
      if (url.port || url.username || url.password) return null;
      path = url.pathname;
    } else if (protocol === `${APP_SCHEME}:`) {
      // zornavo://track/<id> → host "track", pathname "/<id>"
      path = `/${url.hostname}${url.pathname}`.replace(/\/+$/, '') || '/';
      if (url.hostname === '') path = url.pathname || '/';
    } else {
      return null;
    }
  } else {
    if (raw.startsWith('//')) return null;
    path = raw.split(/[?#]/)[0] ?? '/';
  }

  try {
    path = decodeURIComponent(path);
  } catch {
    return null;
  }
  if (path.includes('..') || /[\u0000-\u001f\u007f-\u009f\\]/.test(path)) return null;
  path = path.toLowerCase().replace(/\/{2,}/g, '/');
  if (path.length > 1) path = path.replace(/\/$/, '');
  if (path === '') path = '/';

  return ROUTES.some((r) => r.test(path)) ? path : null;
}
