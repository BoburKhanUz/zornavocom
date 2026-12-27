/**
 * Xatolarni kuzatish (Sentry / o'z serverimizdagi GlitchTip) uchun umumiy, SDK'ga bog'liq bo'lmagan qism:
 * sozlamani muhit o'zgaruvchilaridan o'qish va yuboriladigan hodisadan shaxsga doir ma'lumotlarni olib tashlash.
 *
 * O'zbekiston "Shaxsga doir ma'lumotlar to'g'risida"gi qonuni (ZRU-547) va SECURITY.md talabi: tashqi xizmatga
 * telefon raqam, email, token/parol, cookie/Authorization sarlavhalari, so'rov tanasi va IP manzil chiqmaydi.
 * Foydalanuvchidan faqat ichki `id` (UUID) qoladi. Barcha ilovalar (api, worker, web, studio, admin, mobile)
 * `beforeSend` / `beforeBreadcrumb` da shu funksiyalarni ishlatadi — qoida bitta joyda.
 */

export interface ObservabilityEnv {
  dsn?: string | null;
  environment?: string | null;
  release?: string | null;
  /** Xatolar namunasi (0..1), standart 1. */
  sampleRate?: string | number | null;
  /** Tracing namunasi (0..1), standart 0 (o'chiq). */
  tracesSampleRate?: string | number | null;
}

export interface ObservabilityConfig {
  dsn: string;
  environment: string;
  release: string | undefined;
  sampleRate: number;
  tracesSampleRate: number;
}

const clampRate = (v: string | number | null | undefined, fallback: number): number => {
  if (v === undefined || v === null || v === '') return fallback;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1, Math.max(0, n));
};

/** DSN shakli: `https://<kalit>@<host>[:port]/<yo'l>/<loyiha>` (Sentry va GlitchTip bir xil). */
export function parseSentryDsn(
  dsn: string | null | undefined,
): { origin: string; host: string } | null {
  if (!dsn) return null;
  const raw = dsn.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!u.username || !u.hostname) return null;
    if (!/\/\d+\/?$/.test(u.pathname) && !/\/[\w-]+\/?$/.test(u.pathname)) return null;
    return { origin: `${u.protocol}//${u.host}`, host: u.host };
  } catch {
    return null;
  }
}

/** CSP `connect-src` uchun DSN manbasi (DSN bo'sh yoki noto'g'ri bo'lsa — null). */
export const sentryDsnOrigin = (dsn: string | null | undefined): string | null =>
  parseSentryDsn(dsn)?.origin ?? null;

/**
 * Muhitdan sozlama. DSN bo'sh yoki noto'g'ri — null: SDK umuman ishga tushirilmaydi (tarmoq so'rovi ham yo'q).
 */
export function resolveObservabilityConfig(
  env: ObservabilityEnv,
  defaults: { environment?: string } = {},
): ObservabilityConfig | null {
  const dsn = env.dsn?.trim();
  if (!dsn || !parseSentryDsn(dsn)) return null;
  return {
    dsn,
    environment: env.environment?.trim() || defaults.environment || 'development',
    release: env.release?.trim() || undefined,
    sampleRate: clampRate(env.sampleRate, 1),
    tracesSampleRate: clampRate(env.tracesSampleRate, 0),
  };
}

/**
 * Sentry SDK v11+ `dataCollection` (v10 dagi `sendDefaultPii: false` o'rnida): SDK o'zi yig'adigan ma'lumot
 * minimal — foydalanuvchi maydonlari, cookie, so'rov/javob tanasi, query qiymatlari, lokal o'zgaruvchilar,
 * navbat argumentlari va DB parametrlari yig'ilmaydi; sarlavhalardan faqat xavfsizlari. `scrubEvent` — ikkinchi qatlam.
 */
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: {
    request: {
      allow: ['user-agent', 'accept-language', 'content-type', 'content-length', 'x-request-id'],
    },
    response: false,
  },
  httpBodies: [] as never[],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
};

// ---------- Matnlarni tozalash ----------

/** Belgilar: jurnal/hodisada nima olib tashlanganini ko'rish uchun. */
export const REDACTED = '[redacted]';

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g;
const BEARER = /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{6,}/gi;
/** URL/qatordagi maxfiy parametrlar: `?token=...`, `password=...`, CDN imzosi `sig=...`. */
const SECRET_PARAM =
  /\b(access_token|refresh_token|id_token|token|password|passwd|secret|otp|code|sig|signature|api_key|apikey|key|session|sid|auth|phone|email)=([^&\s#"']+)/gi;
/** Xalqaro format: +998 90 123 45 67, +7 (912) 345-67-89. */
const INTL_PHONE = /\+\d[\d\s().-]{7,18}\d/g;
/** Mahalliy format: 90 123 45 67, (90) 123-45-67. */
const LOCAL_PHONE = /(^|[^\w])\(?\d{2}\)?[\s-]\d{3}[\s-]\d{2}[\s-]\d{2}(?!\d)/g;
/** Uzun raqamlar ketma-ketligi: telefon (998901234567), karta (16), hisob raqami (20). */
const LONG_DIGITS = /(^|[^\w.-])\d{9,20}(?![\w-])/g;
const IPV4 =
  /(^|[^\w.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\w.])/g;
const IPV6 =
  /(^|[^\w:])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,7}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?|::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6}))(?![\w:])/gi;

/** Matndan telefon, email, token, IP va maxfiy parametr qiymatlarini olib tashlaydi. */
export function scrubText(input: string): string {
  if (!input) return input;
  return input
    .replace(JWT, '[jwt]')
    .replace(BEARER, (_m, scheme: string) => `${scheme} ${REDACTED}`)
    .replace(SECRET_PARAM, (_m, k: string) => `${k}=${REDACTED}`)
    .replace(EMAIL, '[email]')
    .replace(INTL_PHONE, '[phone]')
    .replace(LOCAL_PHONE, (_m, pre: string) => `${pre}[phone]`)
    .replace(IPV4, (_m, pre: string) => `${pre}[ip]`)
    .replace(IPV6, (_m, pre: string) => `${pre}[ip]`)
    .replace(LONG_DIGITS, (_m, pre: string) => `${pre}[number]`);
}

// ---------- Obyektlarni tozalash ----------

const SENSITIVE_KEY_PARTS = [
  'password',
  'passwd',
  'secret',
  'token',
  'authorization',
  'cookie',
  'session',
  'otp',
  'phone',
  'email',
  'cardnumber',
  'cvv',
  'iban',
  'apikey',
  'privatekey',
  'accesskey',
  'signature',
  'ipaddress',
  'remoteaddr',
  'forwardedfor',
  'realip',
  'birth',
  'passport',
];
const SENSITIVE_KEYS_EXACT = new Set([
  'pan',
  'ip',
  'inn',
  'stir',
  'pinfl',
  'mfo',
  'sig',
  'auth',
  'pin',
  'card',
  'account',
  'accountnumber',
  'body',
  'data',
  'cookies',
  'headers',
  'password',
]);

/** Kalit nomi maxfiy ma'lumotni bildiradimi (registr va `_`/`-` farqi hisobga olinmaydi). */
export function isSensitiveKey(key: string): boolean {
  const k = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (SENSITIVE_KEYS_EXACT.has(k)) return true;
  return SENSITIVE_KEY_PARTS.some((p) => k.includes(p));
}

const MAX_DEPTH = 8;
const MAX_ARRAY = 100;

/** Ixtiyoriy qiymatni chuqur tozalaydi: maxfiy kalitlar — `[redacted]`, matnlar — `scrubText`. */
export function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[depth]';
  if (Array.isArray(value)) return value.slice(0, MAX_ARRAY).map((v) => scrubValue(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = isSensitiveKey(k) ? REDACTED : scrubValue(v, depth + 1);
  }
  return out;
}

/** Yuboriladigan so'rov sarlavhalari: faqat shular (qolganlari, ayniqsa Authorization/Cookie, tashlanadi). */
const SAFE_HEADERS = new Set([
  'user-agent',
  'accept-language',
  'content-type',
  'content-length',
  'x-request-id',
]);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function scrubRequest(req: Obj): Obj {
  const out: Obj = {};
  if (typeof req.method === 'string') out.method = req.method;
  if (typeof req.url === 'string') out.url = scrubText(req.url);
  // So'rov parametrlari: faqat kalitlar qoladi (qiymatlarda qidiruv matni, token bo'lishi mumkin).
  if (typeof req.query_string === 'string' && req.query_string) {
    out.query_string = req.query_string
      .split('&')
      .map((p) => `${p.split('=')[0]}=${REDACTED}`)
      .join('&');
  } else if (isObj(req.query_string)) {
    out.query_string = Object.fromEntries(Object.keys(req.query_string).map((k) => [k, REDACTED]));
  }
  if (isObj(req.headers)) {
    const headers: Obj = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (SAFE_HEADERS.has(k.toLowerCase())) headers[k] = typeof v === 'string' ? scrubText(v) : v;
    }
    out.headers = headers;
  }
  // `data` (so'rov tanasi), `cookies`, `env` (REMOTE_ADDR) — umuman yuborilmaydi.
  return out;
}

/** Breadcrumb (navigatsiya, fetch, konsol) — matn va ma'lumotlar tozalanadi; HTTP tanasi/sarlavhalari tashlanadi. */
export function scrubBreadcrumb<T>(crumb: T): T {
  if (!isObj(crumb)) return crumb;
  const out: Obj = { ...crumb };
  if (typeof out.message === 'string') out.message = scrubText(out.message);
  if (isObj(out.data)) {
    const data: Obj = {};
    for (const [k, v] of Object.entries(out.data)) {
      if (k === 'url' || k === 'to' || k === 'from')
        data[k] = typeof v === 'string' ? scrubText(v) : v;
      else if (k === 'method' || k === 'status_code' || k === 'reason' || k === 'level')
        data[k] = v;
      else data[k] = isSensitiveKey(k) ? REDACTED : scrubValue(v, 1);
    }
    for (const k of ['request_body', 'response_body', 'body', 'headers', 'arguments'])
      delete data[k];
    out.data = data;
  }
  return out as T;
}

function scrubException(exc: Obj): Obj {
  const out: Obj = { ...exc };
  if (typeof out.value === 'string') out.value = scrubText(out.value);
  if (isObj(out.stacktrace) && Array.isArray(out.stacktrace.frames)) {
    out.stacktrace = {
      ...out.stacktrace,
      // Lokal o'zgaruvchilar (vars) hech qachon yuborilmaydi.
      frames: out.stacktrace.frames.map((f) => {
        if (!isObj(f)) return f;
        const { vars: _vars, ...rest } = f;
        return rest;
      }),
    };
  }
  return out;
}

/**
 * Sentry hodisasini (error yoki transaction) yuborishdan oldin tozalaydi. SDK turlariga bog'lanmaslik uchun
 * umumiy: qaytgan obyekt shu turda. Foydalanuvchidan faqat `id` qoladi; IP, so'rov tanasi, cookie,
 * Authorization va boshqa sarlavhalar olib tashlanadi; matnlar `scrubText` dan o'tadi.
 */
export function scrubEvent<T>(event: T): T {
  if (!isObj(event)) return event;
  const e: Obj = { ...event };

  if (isObj(e.user)) {
    const id = safeUserId(e.user.id);
    if (id) e.user = { id };
    else delete e.user;
  } else delete e.user;

  if (isObj(e.request)) e.request = scrubRequest(e.request);
  if (typeof e.message === 'string') e.message = scrubText(e.message);
  if (isObj(e.logentry)) {
    const le: Obj = { ...e.logentry };
    if (typeof le.message === 'string') le.message = scrubText(le.message);
    if (typeof le.formatted === 'string') le.formatted = scrubText(le.formatted);
    if (Array.isArray(le.params)) le.params = le.params.map((p) => scrubValue(p, 1));
    e.logentry = le;
  }
  if (isObj(e.exception) && Array.isArray(e.exception.values)) {
    e.exception = {
      ...e.exception,
      values: e.exception.values.map((v) => (isObj(v) ? scrubException(v) : v)),
    };
  }
  if (Array.isArray(e.breadcrumbs)) e.breadcrumbs = e.breadcrumbs.map((b) => scrubBreadcrumb(b));
  else if (isObj(e.breadcrumbs) && Array.isArray(e.breadcrumbs.values)) {
    e.breadcrumbs = {
      ...e.breadcrumbs,
      values: e.breadcrumbs.values.map((b) => scrubBreadcrumb(b)),
    };
  }
  if (isObj(e.extra)) e.extra = scrubValue(e.extra);
  if (isObj(e.contexts)) {
    const ctx = scrubValue(e.contexts) as Obj;
    // Qurilma/brauzer kontekstidagi IP va geo ma'lumot yuborilmaydi.
    delete ctx.geo;
    e.contexts = ctx;
  }
  if (isObj(e.tags)) {
    e.tags = Object.fromEntries(
      Object.entries(e.tags).map(([k, v]) => [
        k,
        isSensitiveKey(k) ? REDACTED : typeof v === 'string' ? scrubText(v) : v,
      ]),
    );
  }
  if (typeof e.transaction === 'string') e.transaction = scrubText(e.transaction);
  if (Array.isArray(e.spans)) {
    e.spans = e.spans.map((s) => {
      if (!isObj(s)) return s;
      const span: Obj = { ...s };
      if (typeof span.description === 'string') span.description = scrubText(span.description);
      if (isObj(span.data)) span.data = scrubValue(span.data);
      return span;
    });
  }
  return e as T;
}

/**
 * Hisobot uchun xavfsiz ichki foydalanuvchi id: faqat UUID. Telefon raqam yoki email "id" sifatida
 * berilsa ham (xato bilan) yuborilmaydi.
 */
export function safeUserId(id: unknown): string | undefined {
  if (typeof id !== 'string') return undefined;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    ? id
    : undefined;
}
