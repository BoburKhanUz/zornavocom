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
  /^\/notifications(\/settings)?$/,
  /^\/login$/,
  new RegExp(`^/(track|album|artist)/${UUID}$`),
  new RegExp(`^/playlist/(${UUID}|liked)$`),
  new RegExp(`^/collection/${UUID}$`),
  /^\/premium(\/(return|invite|subscription))?$/,
];

/**
 * Query parametrlari faqat shu marshrutlar uchun va faqat ruxsat etilganlari saqlanadi (qiymat formati tekshiriladi).
 * To'lov qaytishi (`/premium/return?paymentId=`) va oilaviy taklif (`/premium/invite?token=`).
 */
const QUERY_RULES: [RegExp, Record<string, RegExp>][] = [
  [
    /^\/premium(\/(return|invite|subscription))?$/,
    { paymentId: new RegExp(`^${UUID}$`, 'i'), token: /^[A-Za-z0-9_-]{16,128}$/ },
  ],
  // Hamkorlikdagi pleylist taklifi: `/playlist/<id>?collab=<token>` (API formati: 16–32 belgi, base64url)
  [new RegExp(`^/playlist/${UUID}$`), { collab: /^[A-Za-z0-9_-]{16,32}$/ }],
];

function safeQuery(search: string, QUERY_PARAMS: Record<string, RegExp>): string {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return '';
  }
  const out = new URLSearchParams();
  for (const [key, re] of Object.entries(QUERY_PARAMS)) {
    const values = params.getAll(key);
    // Bitta qiymat va to'g'ri format; takrorlangan yoki noto'g'ri — tashlab yuboriladi.
    if (values.length === 1 && re.test(values[0]!)) out.set(key, values[0]!);
  }
  const q = out.toString();
  return q ? `?${q}` : '';
}

/** Kirish yo'lini tekshiradi; xavfsiz ichki yo'l yoki `null` (rad etildi) qaytaradi. */
export function validateDeepLink(input: string): string | null {
  let path: string;
  let search = '';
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
      search = url.search;
    } else if (protocol === `${APP_SCHEME}:`) {
      // zornavo://track/<id> → host "track", pathname "/<id>"
      path = `/${url.hostname}${url.pathname}`.replace(/\/+$/, '') || '/';
      if (url.hostname === '') path = url.pathname || '/';
      search = url.search;
    } else {
      return null;
    }
  } else {
    if (raw.startsWith('//')) return null;
    path = raw.split(/[?#]/)[0] ?? '/';
    const q = /\?([^#]*)/.exec(raw);
    search = q?.[1] ? `?${q[1]}` : '';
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

  if (!ROUTES.some((r) => r.test(path))) return null;
  const rule = QUERY_RULES.find(([re]) => re.test(path));
  return rule ? `${path}${safeQuery(search, rule[1])}` : path;
}
