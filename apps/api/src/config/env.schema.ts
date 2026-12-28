import { LOCAL_URL_MESSAGE, localUrlKeys } from './public-url';
import { BlockList, isIP } from 'node:net';
import { z } from 'zod';

const csv = z
  .string()
  .optional()
  .default('')
  .transform((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) =>
      v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase()),
    );

/**
 * `.env.example`, `infra/dev` va test sozlamalaridagi ma'lum (ommaviy) qiymatlar — productionda taqiqlangan.
 * Bu ro'yxatni `.env.example` o'zgarsa yangilang.
 */
export const KNOWN_DEV_VALUES: readonly string[] = [
  'change-me-access',
  'change-me-refresh',
  'change-me-otp-secret-min-16',
  'change-me-cdn-signing-secret',
  'ZGV2LW9ubHktZmllbGQta2V5LWNoYW5nZS1tZS0zMmI=',
  'dev-master-key-change-me',
  'zornavo-dev-secret',
  'minioadmin',
  'test-access-secret-0123456789abcdef',
  'test-refresh-secret-0123456789abcdef',
  'test-otp-secret-0123456789abcdef',
  'test-cdn-secret-0123456789abcdef',
];
/** Placeholder ko'rinishidagi qiymatlar (`change-me`, `change-me-hex`, ...). */
const PLACEHOLDER_RE = /change-?me|replace-?me|example|dev-only|insecure/i;

/** `TRUSTED_PROXY_CIDRS` ni tekshiradi va BlockList'ga aylantiradi. */
export function parseCidrs(list: readonly string[]): BlockList {
  const bl = new BlockList();
  for (const raw of list) {
    const [addr, bitsRaw] = raw.split('/');
    const family = isIP(addr);
    if (!family) throw new Error(`TRUSTED_PROXY_CIDRS: noto'g'ri manzil ${raw}`);
    const type = family === 6 ? 'ipv6' : 'ipv4';
    if (bitsRaw === undefined) {
      bl.addAddress(addr, type);
    } else {
      const bits = Number(bitsRaw);
      if (!Number.isInteger(bits) || bits < 0 || bits > (family === 6 ? 128 : 32))
        throw new Error(`TRUSTED_PROXY_CIDRS: noto'g'ri prefiks ${raw}`);
      bl.addSubnet(addr, bits, type);
    }
  }
  return bl;
}

/**
 * Muhit o'zgaruvchilari sxemasi. Ilova ishga tushganda tekshiriladi — noto'g'ri bo'lsa ishga tushmaydi.
 * Yangi o'zgaruvchi qo'shilsa `.env.example` ga ham yozing.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_ENV: z.enum(['local', 'test', 'staging', 'production']).default('local'),
    API_PORT: z.coerce.number().int().default(4000),
    API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
    /** Tinglovchi web ilovasi (ulashish havolalari, OG `url`, email havolalari `/verify-email` …): https://zornavo.com */
    WEB_PUBLIC_URL: z.string().url().default('http://localhost:3000'),
    /** Studio (artist/leybl kabinetlari) ochiq manzillari — taklif havolalari uchun. */
    STUDIO_ARTIST_URL: z.string().url().default('http://localhost:3001'),
    STUDIO_LABEL_URL: z.string().url().default('http://localhost:3001'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    /**
     * Faqat ishonchli proksi (Cloudflare → Traefik) ortida true. Klient IP `CF-Connecting-IP` (bo'lmasa
     * X-Forwarded-For) dan FAQAT so'rov `TRUSTED_PROXY_CIDRS` dagi manzildan kelganda olinadi; aks holda soket manzili.
     */
    TRUST_PROXY: bool(false),
    /** Ishonchli proksi (Traefik) manzillari/CIDR, vergul bilan. Productionda TRUST_PROXY=true bo'lsa majburiy. */
    TRUSTED_PROXY_CIDRS: csv,
    /** /metrics va /health/details uchun Bearer token. Productionda majburiy (≥ 32 belgi). */
    METRICS_ENABLED: bool(true),
    METRICS_TOKEN: z.string().optional().default(''),
    /** Swagger (/docs). Standart o'chiq; productionda faqat SWAGGER_ALLOW_IN_PROD=true bilan yoqiladi. */
    SWAGGER_ENABLED: bool(false),
    SWAGGER_ALLOW_IN_PROD: bool(false),
    BODY_LIMIT_BYTES: z.coerce.number().int().positive().default(1_048_576),

    /** Ilova ulanishi: prod'da PgBouncer transaction pool (prepared statement'lar bilan, `pgbouncer=true` siz). */
    DATABASE_URL: z.string().min(1),
    /** Faqat migratsiyalar/DDL uchun (zornavo_migrator, PgBouncer session pool). Ilova ishlatmaydi. */
    MIGRATE_DATABASE_URL: z.string().optional().default(''),
    REDIS_URL: z.string().min(1).default('redis://localhost:6379'),

    JWT_ACCESS_SECRET: z.string().min(16),
    JWT_REFRESH_SECRET: z.string().min(16),
    JWT_ACCESS_TTL: z.coerce.number().int().positive().default(900),
    JWT_REFRESH_TTL: z.coerce.number().int().positive().default(2_592_000),
    /** OTP kodlarini HMAC bilan xeshlash uchun maxfiy kalit. */
    OTP_SECRET: z.string().min(16),
    CORS_ORIGINS: csv,
    COOKIE_DOMAIN: z.string().optional().default(''),
    COOKIE_SECURE: bool(false),
    /**
     * Admin API alohida hostda bo'lsa (masalan `admin-api.zornavo.com`): shu hostga kelgan so'rovlar uchun cookie
     * doirasi `ADMIN_COOKIE_DOMAIN` (bo'sh — host-only, Secure bo'lsa `__Host-` prefiksli). Bo'sh — o'chiq.
     */
    ADMIN_API_HOST: z.string().optional().default(''),
    ADMIN_COOKIE_DOMAIN: z.string().optional().default(''),

    /** `1:<base64 32 bayt>,2:<base64 32 bayt>` — maydon shifrlash kalitlari (versiyali). */
    FIELD_ENCRYPTION_KEYS: z.string().min(1),
    FIELD_ENCRYPTION_ACTIVE_VERSION: z.coerce.number().int().positive().default(1),

    SMS_PROVIDERS: csv,
    ESKIZ_API_URL: z.string().url().default('https://notify.eskiz.uz/api'),
    ESKIZ_EMAIL: z.string().optional().default(''),
    ESKIZ_PASSWORD: z.string().optional().default(''),
    ESKIZ_FROM: z.string().optional().default('4546'),
    PLAYMOBILE_API_URL: z.string().url().default('https://send.smsxabar.uz/broker-api/send'),
    PLAYMOBILE_LOGIN: z.string().optional().default(''),
    PLAYMOBILE_PASSWORD: z.string().optional().default(''),
    PLAYMOBILE_ORIGINATOR: z.string().optional().default(''),
    /** sms.onlinegroup.uz gateway (docs/SMS.md). Kalit faqat `X-API-Key` sarlavhasida yuboriladi, logga yozilmaydi. */
    ONLINEGROUP_BASE_URL: z.string().url().default('https://sms.onlinegroup.uz'),
    ONLINEGROUP_API_KEY: z.string().optional().default(''),
    /** Webhook imzosi: X-Signature = hex(HMAC-SHA256(xom tana, secret)). */
    ONLINEGROUP_WEBHOOK_SECRET: z.string().optional().default(''),
    /** Ixtiyoriy: webhook faqat shu IP'lardan qabul qilinadi (vergul bilan). Bo'sh — cheklovsiz (imzo baribir majburiy). */
    ONLINEGROUP_WEBHOOK_IPS: csv,
    SMS_HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(8000),

    GOOGLE_CLIENT_IDS: csv,
    /** Apple Sign In: ruxsat etilgan `aud` qiymatlari (iOS bundle ID, web Services ID), vergul bilan. */
    APPLE_CLIENT_IDS: csv,
    /**
     * Xat yuborish: `queue` — BullMQ `mail` navbati (worker SMTP orqali yuboradi); `console` — faqat dev/test:
     * xat (havola bilan) API logiga yoziladi. Productionda faqat `queue`.
     */
    MAIL_TRANSPORT: z.enum(['console', 'queue']).default('console'),
    TELEGRAM_BOT_TOKEN: z.string().optional().default(''),
    /**
     * Botga kelgan xabarlarni shu API olsinmi. `false` — faqat bir xil bot tokeni boshqa muhitda (masalan staging)
     * ishlatilganda: Telegram bitta botga bitta tinglovchini qabul qiladi.
     */
    TELEGRAM_BOT_POLLING: bool(true),
    TURNSTILE_SECRET_KEY: z.string().optional().default(''),

    S3_ENDPOINT: z.string().url().default('http://localhost:9000'),
    S3_REGION: z.string().default('auto'),
    S3_ACCESS_KEY_ID: z.string().default(''),
    S3_SECRET_ACCESS_KEY: z.string().default(''),
    S3_BUCKET_ORIGINALS: z.string().default('zornavo-originals'),
    S3_BUCKET_MEDIA: z.string().default('zornavo-media'),
    S3_BUCKET_UPLOADS: z.string().default('zornavo-uploads'),
    S3_FORCE_PATH_STYLE: bool(true),
    /**
     * Maxfiy hujjatlar (KYC/ariza hujjatlari, shartnoma PDF'lari, ma'lumot eksportlari) — alohida bucket va
     * alohida endpoint (O'zbekistondagi saqlash, shaxsiy ma'lumotlarni lokalizatsiya talabi). Bo'sh qoldirilsa
     * asosiy S3_* qiymatlari ishlatiladi (productionda ogohlantirish logga yoziladi; infra sozlagach majburiy qilinadi).
     */
    S3_BUCKET_PRIVATE_LOCAL: z.string().default('zornavo-private'),
    S3_PRIVATE_ENDPOINT: z.string().url().optional().or(z.literal('')).default(''),
    S3_PRIVATE_REGION: z.string().default(''),
    S3_PRIVATE_ACCESS_KEY_ID: z.string().default(''),
    S3_PRIVATE_SECRET_ACCESS_KEY: z.string().default(''),
    S3_PRIVATE_FORCE_PATH_STYLE: bool(true),
    CDN_PUBLIC_URL: z.string().url().default('http://localhost:9000/zornavo-media'),
    /** CDN (Cloudflare Worker) imzolangan havolalarni tekshiradigan HMAC kalit. */
    CDN_SIGNING_SECRET: z.string().min(16),
    MEDIA_URL_TTL_SEC: z.coerce.number().int().positive().default(300),
    UPLOAD_URL_TTL_SEC: z.coerce.number().int().positive().default(600),

    SUPER_ADMIN_PHONE: z.string().optional().default(''),
    SUPER_ADMIN_EMAIL: z.string().optional().default(''),
    SUPER_ADMIN_PASSWORD: z.string().optional().default(''),
    /** Meilisearch (qidiruv). Bo'sh — faqat PostgreSQL pg_trgm zaxira qidiruvi. */
    MEILI_URL: z.string().url().optional().or(z.literal('')).default(''),
    /** Meilisearch kaliti (server tomoni: indeks sozlash va yozish uchun). */
    MEILI_MASTER_KEY: z.string().optional().default(''),
    /** Favqulodda: admin IP ro'yxati cheklovini o'chiradi (super admin bloklanib qolganda). Odatda false. */
    ADMIN_IP_ALLOWLIST_BREAK_GLASS: bool(false),
    /** Indeks nomlari prefiksi (bitta Meili'da bir nechta muhit: `zv_`, `zv_staging_`). */
    MEILI_INDEX_PREFIX: z
      .string()
      .regex(/^[a-z0-9_]*$/)
      .default('zv_'),
    /** Qidiruv so'rovi uchun vaqt chegarasi (ms); oshsa pg_trgm zaxirasiga o'tiladi. */
    MEILI_TIMEOUT_MS: z.coerce.number().int().positive().default(1500),
    /**
     * pg_trgm zaxira qidiruvi (Meilisearch ishlamaganda) uchun bir instansiyadagi parallel so'rovlar chegarasi.
     * Har biri 1 DB ulanishi oladi; ortig'i 3 s kutadi, so'ng 503 SEARCH_BUSY (DB pulini himoya qiladi).
     */
    SEARCH_DB_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(3),
    /**
     * Yuk tashlash (common/http/load-shed.ts, docs/runbooks/scaling.md): to'yinganda 503 OVERLOADED + Retry-After.
     * Event-loop o'rtacha kechikishi (ms, oyna LOAD_SHED_SAMPLE_MS) yoki bir vaqtdagi so'rovlar soni (0 — o'chiq)
     * chegaradan oshsa. Healthcheck, /metrics va to'lov/SMS webhook'lari hech qachon rad etilmaydi.
     */
    LOAD_SHED_ENABLED: bool(true),
    LOAD_SHED_MAX_EVENT_LOOP_DELAY_MS: z.coerce.number().int().min(0).max(10_000).default(150),
    LOAD_SHED_MAX_IN_FLIGHT: z.coerce.number().int().min(0).max(100_000).default(64),
    LOAD_SHED_RETRY_AFTER_SEC: z.coerce.number().int().min(1).max(300).default(2),
    LOAD_SHED_SAMPLE_MS: z.coerce.number().int().min(50).max(10_000).default(500),
  })
  .superRefine((env, ctx) => {
    try {
      parseCidrs(env.TRUSTED_PROXY_CIDRS);
    } catch (e) {
      ctx.addIssue({
        code: 'custom',
        path: ['TRUSTED_PROXY_CIDRS'],
        message: (e as Error).message,
      });
    }
    if (env.NODE_ENV === 'production') {
      const issue = (key: string, message: string) =>
        ctx.addIssue({ code: 'custom', path: [key], message });
      for (const key of [
        'JWT_ACCESS_SECRET',
        'JWT_REFRESH_SECRET',
        'OTP_SECRET',
        'CDN_SIGNING_SECRET',
      ] as const) {
        if (env[key].length < 32 || env[key].startsWith('change-me'))
          issue(key, 'productionda kamida 32 belgili tasodifiy qiymat kerak');
      }
      for (const key of localUrlKeys(env, [
        'API_PUBLIC_URL',
        'WEB_PUBLIC_URL',
        'STUDIO_ARTIST_URL',
        'STUDIO_LABEL_URL',
        'S3_ENDPOINT',
        'CDN_PUBLIC_URL',
      ]))
        issue(key, LOCAL_URL_MESSAGE);
      // Ma'lum dev/namuna qiymatlari (repoda ochiq) — productionda taqiqlangan.
      const secretKeys = [
        'JWT_ACCESS_SECRET',
        'JWT_REFRESH_SECRET',
        'OTP_SECRET',
        'CDN_SIGNING_SECRET',
        'FIELD_ENCRYPTION_KEYS',
        'S3_ACCESS_KEY_ID',
        'S3_SECRET_ACCESS_KEY',
        'S3_PRIVATE_ACCESS_KEY_ID',
        'S3_PRIVATE_SECRET_ACCESS_KEY',
        'MEILI_MASTER_KEY',
        'METRICS_TOKEN',
        'TURNSTILE_SECRET_KEY',
        'SUPER_ADMIN_PASSWORD',
        'ONLINEGROUP_API_KEY',
        'ONLINEGROUP_WEBHOOK_SECRET',
      ] as const;
      for (const key of secretKeys) {
        const value = env[key];
        if (!value) continue;
        if (KNOWN_DEV_VALUES.some((d) => value.includes(d)) || PLACEHOLDER_RE.test(value)) {
          issue(
            key,
            'productionda dev/namuna qiymati (.env.example) ishlatilgan — yangi maxfiy qiymat yarating',
          );
        }
      }
      if (
        new Set([
          env.JWT_ACCESS_SECRET,
          env.JWT_REFRESH_SECRET,
          env.OTP_SECRET,
          env.CDN_SIGNING_SECRET,
        ]).size < 4
      ) {
        issue('JWT_ACCESS_SECRET', "JWT/OTP/CDN sirlari har xil bo'lishi kerak");
      }
      if (!env.COOKIE_SECURE) issue('COOKIE_SECURE', "productionda true bo'lishi shart");
      if (env.MAIL_TRANSPORT !== 'queue')
        issue(
          'MAIL_TRANSPORT',
          'productionda faqat queue (console mailer havolalarni logga yozadi)',
        );
      if (env.SMS_PROVIDERS.includes('mock'))
        issue('SMS_PROVIDERS', 'productionda mock provayder taqiqlangan');
      // OnlineGroup kalitlari deploydan keyin admin paneldagi Integratsiyalar sahifasidan ham kiritilishi mumkin
      // (docs/DECISIONS.md). Shuning uchun bo'sh qiymat xato emas — provayder "sozlanmagan" deb o'tkazib yuboriladi.
      // Berilgan bo'lsa esa formati tekshiriladi.
      if (
        env.ONLINEGROUP_API_KEY &&
        (!env.ONLINEGROUP_API_KEY.startsWith('sk_') || PLACEHOLDER_RE.test(env.ONLINEGROUP_API_KEY))
      ) {
        issue('ONLINEGROUP_API_KEY', 'OnlineGroup kaliti sk_ bilan boshlanishi kerak');
      }
      if (
        env.ONLINEGROUP_WEBHOOK_SECRET &&
        (env.ONLINEGROUP_WEBHOOK_SECRET.length < 16 ||
          PLACEHOLDER_RE.test(env.ONLINEGROUP_WEBHOOK_SECRET))
      ) {
        issue(
          'ONLINEGROUP_WEBHOOK_SECRET',
          "OnlineGroup webhook siri kamida 16 belgi bo'lishi kerak",
        );
      }
      if (env.SWAGGER_ENABLED && !env.SWAGGER_ALLOW_IN_PROD) {
        issue(
          'SWAGGER_ENABLED',
          "productionda Swagger o'chiq bo'lishi kerak (zarur bo'lsa SWAGGER_ALLOW_IN_PROD=true)",
        );
      }
      if (env.METRICS_ENABLED && env.METRICS_TOKEN.length < 32)
        issue('METRICS_TOKEN', 'productionda kamida 32 belgili token majburiy');
      if (env.TRUST_PROXY && env.TRUSTED_PROXY_CIDRS.length === 0) {
        issue(
          'TRUSTED_PROXY_CIDRS',
          "TRUST_PROXY=true bo'lsa ishonchli proksi CIDR'lari majburiy (masalan Traefik tarmog'i)",
        );
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Muhit o'zgaruvchilari noto'g'ri:\n${issues}`);
  }
  return parsed.data;
}
