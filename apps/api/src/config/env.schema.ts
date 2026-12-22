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
    .transform((v) => (v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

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
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    /**
     * Faqat ishonchli proksi (Cloudflare → Traefik) ortida true. true bo'lsa klient IP `CF-Connecting-IP`
     * (bo'lmasa X-Forwarded-For) dan olinadi; false bo'lsa sarlavhalar e'tiborsiz (soxtalashtirib bo'lmaydi).
     */
    TRUST_PROXY: bool(false),
    /** /metrics uchun ixtiyoriy Bearer token. Proksi orqali kelgan so'rovlarga /metrics har doim yopiq. */
    METRICS_ENABLED: bool(true),
    METRICS_TOKEN: z.string().optional().default(''),
    SWAGGER_ENABLED: bool(true),
    BODY_LIMIT_BYTES: z.coerce.number().int().positive().default(1_048_576),

    /** Ilova ulanishi: prod'da PgBouncer transaction pool (`?pgbouncer=true`). */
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
    ONLINEGROUP_API_URL: z.string().url().default('https://sms.onlinegroup.uz'),
    ONLINEGROUP_SEND_PATH: z.string().default('/api/v1/sms/send'),
    ONLINEGROUP_TOKEN: z.string().optional().default(''),
    ONLINEGROUP_FROM: z.string().optional().default(''),
    SMS_HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(8000),

    GOOGLE_CLIENT_IDS: csv,
    TELEGRAM_BOT_TOKEN: z.string().optional().default(''),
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
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'OTP_SECRET', 'CDN_SIGNING_SECRET'] as const) {
        if (env[key].length < 32 || env[key].startsWith('change-me')) {
          ctx.addIssue({ code: 'custom', path: [key], message: 'productionda kamida 32 belgili tasodifiy qiymat kerak' });
        }
      }
      if (!env.COOKIE_SECURE) ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'productionda true bo\'lishi shart' });
      if (env.SMS_PROVIDERS.includes('mock')) {
        ctx.addIssue({ code: 'custom', path: ['SMS_PROVIDERS'], message: 'productionda mock provayder taqiqlangan' });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Muhit o'zgaruvchilari noto'g'ri:\n${issues}`);
  }
  return parsed.data;
}
