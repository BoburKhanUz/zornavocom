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
  new RegExp(`^/(user|mood)/${UUID}$`),
  // W35: ommaviy profil `@username` (yo'l kichik harfga o'tkaziladi; format @zornavo/shared usernames bilan mos).
  /^\/u\/[a-z0-9._]{3,30}$/,
  // W35: klip (qisqa havola / bildirishnoma / web havolasi ilovada ochiladi).
  new RegExp(`^/video/${UUID}$`),
  /^\/discover-weekly$/,
  /^\/premium(\/(return|invite|subscription))?$/,
  // "Erta tinglash": artist ulashgan havola va mahalliy to'lovdan qaytish (`?purchaseId=&paymentId=`).
  new RegExp(`^/presale/(${UUID}|return)$`),
];

/**
 * Query parametrlari faqat shu marshrutlar uchun va faqat ruxsat etilganlari saqlanadi (qiymat formati tekshiriladi).
 * To'lov qaytishi (`/premium/return?paymentId=`) va oilaviy taklif (`/premium/invite?token=`).
 */
const QUERY_ROUTES = /^\/(premium(\/(return|invite|subscription))?|presale\/return)$/;
const QUERY_PARAMS: Record<string, RegExp> = {
  paymentId: new RegExp(`^${UUID}$`, 'i'),
  purchaseId: new RegExp(`^${UUID}$`, 'i'),
  token: /^[A-Za-z0-9_-]{16,128}$/,
};
/** Trek: `?comments=1` — izohlar yorlig'i (izohga javob bildirishnomasi). */
const TRACK_ROUTE = new RegExp(`^/track/${UUID}$`);
const TRACK_PARAMS: Record<string, RegExp> = { comments: /^1$/ };

/**
 * Registrga sezgir marshrutlar (ulashish tokeni, qisqa havola kodi): yo'l kichik harfga o'tkazilmaydi,
 * faqat bo'lim nomi registrsiz solishtiriladi. Token/kod formati `@zornavo/shared` bilan bir xil.
 */
const CASE_SENSITIVE: { re: RegExp; build: (m: RegExpExecArray) => string }[] = [
  {
    re: /^\/playlist\/shared\/([A-Za-z0-9_-]{16,128})\/?$/i,
    build: (m) => `/playlist/shared/${m[1]}`,
  },
  { re: /^\/s\/([A-Za-z0-9_-]{4,32})\/?$/i, build: (m) => `/s/${m[1]}` },
];

function safeQuery(search: string, allowed: Record<string, RegExp> = QUERY_PARAMS): string {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return '';
  }
  const out = new URLSearchParams();
  for (const [key, re] of Object.entries(allowed)) {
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
  for (const { re, build } of CASE_SENSITIVE) {
    const m = re.exec(path);
    if (m) return build(m);
  }
  path = path.toLowerCase().replace(/\/{2,}/g, '/');
  if (path.length > 1) path = path.replace(/\/$/, '');
  if (path === '') path = '/';

  if (!ROUTES.some((r) => r.test(path))) return null;
  if (QUERY_ROUTES.test(path)) return `${path}${safeQuery(search)}`;
  if (TRACK_ROUTE.test(path)) return `${path}${safeQuery(search, TRACK_PARAMS)}`;
  return path;
}
