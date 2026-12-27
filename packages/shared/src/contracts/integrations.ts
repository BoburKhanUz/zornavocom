/**
 * Uchinchi tomon integratsiyalari "seyfi" (admin panel → Integratsiyalar). Super admin deploydan keyin
 * provayder kalitlarini panelda kiritadi; qiymatlar API'da AES-256-GCM bilan shifrlanadi va HECH QACHON
 * qaytarilmaydi (faqat `configured`, `last4`, kim/qachon). Ochiq maydonlar (client id, site key) ochiq qaytadi.
 *
 * Konteynerlar ishga tushishida kerak bo'lgan infra sirlari (DB/Redis URL, JWT/OTP/maydon shifrlash kalitlari,
 * ilovaning o'z S3/R2 kalitlari, backup) panelda tahrirlanmaydi: `readOnly` — faqat holat ("server orqali sozlangan").
 *
 * Ustuvorlik (har bir maydon uchun): seyf (DB) > muhit o'zgaruvchisi (`env`, birinchi bo'sh bo'lmagani) > `default`.
 */
import { z } from 'zod';

export const INTEGRATION_CATEGORIES = [
  'sms',
  'payments',
  'auth',
  'messaging',
  'email',
  'push',
  'security',
  'storage',
  'infra',
] as const;
export type IntegrationCategory = (typeof INTEGRATION_CATEGORIES)[number];

/** `secret` — faqat yoziladi (hech qachon qaytmaydi); `public` — ochiq qaytariladi (client id, site key, login). */
export const INTEGRATION_FIELD_KINDS = ['secret', 'public'] as const;
export type IntegrationFieldKind = (typeof INTEGRATION_FIELD_KINDS)[number];

export const INTEGRATION_FIELD_FORMATS = [
  'text',
  'multiline',
  'email',
  'url',
  'host',
  'port',
  'list',
  'select',
] as const;
export type IntegrationFieldFormat = (typeof INTEGRATION_FIELD_FORMATS)[number];

/** Ulanishni tekshirish turi: `remote` — provayder API'siga so'rov, `local` — format/kalit tekshiruvi, `none` — yo'q. */
export type IntegrationTestKind = 'remote' | 'local' | 'none';

export interface IntegrationFieldDef {
  readonly key: string;
  readonly kind: IntegrationFieldKind;
  readonly format: IntegrationFieldFormat;
  readonly required: boolean;
  /** Muhit o'zgaruvchilari (zaxira manba), tartib bo'yicha birinchi bo'sh bo'lmagani olinadi. */
  readonly env?: readonly string[];
  readonly default?: string;
  readonly maxLength?: number;
  /** Faqat `secret` uchun: oxirgi 4 belgini ko'rsatish (uzun tasodifiy tokenlar uchun xavfsiz). */
  readonly showLast4?: boolean;
  /** `select` formati uchun ruxsat etilgan qiymatlar. */
  readonly options?: readonly string[];
}

export interface IntegrationDef {
  readonly id: string;
  readonly category: IntegrationCategory;
  /** Panelda tahrirlanmaydi — faqat env/sops (konteyner ishga tushishida kerak). */
  readonly readOnly?: boolean;
  /** O'zgartirish to'rt ko'z (boshqa super admin tasdig'i) talab qiladi — to'lov provayderlari. */
  readonly fourEyes?: boolean;
  readonly test: IntegrationTestKind;
  readonly fields: readonly IntegrationFieldDef[];
}

type FieldOf<K extends string> = IntegrationFieldDef & { readonly key: K };
const secret = <K extends string>(
  key: K,
  env: readonly string[],
  extra: Partial<IntegrationFieldDef> = {},
): FieldOf<K> => ({
  kind: 'secret',
  format: 'text',
  required: true,
  env,
  maxLength: 512,
  ...extra,
  key,
});
const pub = <K extends string>(
  key: K,
  env: readonly string[],
  extra: Partial<IntegrationFieldDef> = {},
): FieldOf<K> => ({
  kind: 'public',
  format: 'text',
  required: true,
  env,
  maxLength: 512,
  ...extra,
  key,
});

/** Integratsiyalar ro'yxati — API, admin UI va hujjat (docs/INTEGRATIONS.md) uchun yagona manba. */
export const INTEGRATIONS = {
  // ---------- SMS ----------
  'sms.eskiz': {
    id: 'sms.eskiz',
    category: 'sms',
    test: 'remote',
    fields: [
      pub('email', ['ESKIZ_EMAIL'], { format: 'email', maxLength: 254 }),
      secret('password', ['ESKIZ_PASSWORD']),
      pub('from', ['ESKIZ_FROM'], { required: false, maxLength: 32, default: '4546' }),
      pub('apiUrl', ['ESKIZ_API_URL'], {
        format: 'url',
        required: false,
        default: 'https://notify.eskiz.uz/api',
      }),
    ],
  },
  'sms.playmobile': {
    id: 'sms.playmobile',
    category: 'sms',
    test: 'none',
    fields: [
      pub('login', ['PLAYMOBILE_LOGIN'], { maxLength: 128 }),
      secret('password', ['PLAYMOBILE_PASSWORD']),
      pub('originator', ['PLAYMOBILE_ORIGINATOR'], { maxLength: 32 }),
      pub('apiUrl', ['PLAYMOBILE_API_URL'], {
        format: 'url',
        required: false,
        default: 'https://send.smsxabar.uz/broker-api/send',
      }),
    ],
  },
  'sms.onlinegroup': {
    id: 'sms.onlinegroup',
    category: 'sms',
    test: 'remote',
    fields: [
      secret('apiKey', ['ONLINEGROUP_API_KEY', 'ONLINEGROUP_TOKEN'], { showLast4: true }),
      secret('webhookSecret', ['ONLINEGROUP_WEBHOOK_SECRET'], { required: false }),
      pub('webhookIps', ['ONLINEGROUP_WEBHOOK_IPS'], {
        format: 'list',
        required: false,
        maxLength: 1024,
      }),
      pub('from', ['ONLINEGROUP_FROM'], { required: false, maxLength: 32 }),
      pub('baseUrl', ['ONLINEGROUP_BASE_URL', 'ONLINEGROUP_API_URL'], {
        format: 'url',
        required: false,
        default: 'https://sms.onlinegroup.uz',
      }),
    ],
  },
  // ---------- To'lovlar (to'rt ko'z) ----------
  'payments.payme': {
    id: 'payments.payme',
    category: 'payments',
    fourEyes: true,
    test: 'local',
    fields: [
      pub('merchantId', ['PAYME_MERCHANT_ID'], { maxLength: 64 }),
      secret('key', ['PAYME_KEY', 'PAYME_SECRET_KEY'], { showLast4: true }),
      secret('testKey', ['PAYME_TEST_KEY'], { required: false, showLast4: true }),
    ],
  },
  'payments.click': {
    id: 'payments.click',
    category: 'payments',
    fourEyes: true,
    test: 'local',
    fields: [
      pub('serviceId', ['CLICK_SERVICE_ID'], { maxLength: 32 }),
      pub('merchantId', ['CLICK_MERCHANT_ID'], { maxLength: 32 }),
      secret('secretKey', ['CLICK_SECRET_KEY'], { showLast4: true }),
      pub('merchantUserId', ['CLICK_MERCHANT_USER_ID'], { maxLength: 32 }),
    ],
  },
  // Maydonlar billing aynan o'qiydigan qiymatlarga mos (apps/api/src/billing/billing.config.ts); env zaxirasi —
  // billing env nomlari, eski nomlar ikkinchi o'rinda (orqaga moslik).
  'payments.uzum': {
    id: 'payments.uzum',
    category: 'payments',
    fourEyes: true,
    test: 'local',
    fields: [
      pub('serviceId', ['UZUM_SERVICE_ID', 'UZUM_TERMINAL_ID'], { maxLength: 64 }),
      pub('webhookLogin', ['UZUM_WEBHOOK_LOGIN'], { maxLength: 128 }),
      secret('webhookPassword', ['UZUM_WEBHOOK_PASSWORD']),
      secret('hmacSecret', ['UZUM_WEBHOOK_HMAC_SECRET', 'UZUM_WEBHOOK_SECRET'], {
        required: false,
      }),
    ],
  },
  'payments.card': {
    id: 'payments.card',
    category: 'payments',
    fourEyes: true,
    test: 'local',
    fields: [
      pub('provider', ['CARD_PROVIDER'], {
        format: 'select',
        options: ['octo'],
        default: 'octo',
        required: false,
        maxLength: 32,
      }),
      pub('shopId', ['OCTO_SHOP_ID'], { maxLength: 64 }),
      secret('secret', ['OCTO_SECRET', 'CARD_SECRET_KEY'], { showLast4: true }),
      secret('uniqueKey', ['OCTO_UNIQUE_KEY', 'CARD_WEBHOOK_SECRET'], { required: false }),
      pub('apiUrl', ['OCTO_API_URL'], {
        format: 'url',
        required: false,
        default: 'https://secure.octo.uz',
      }),
    ],
  },
  // ---------- Kirish ----------
  'auth.google': {
    id: 'auth.google',
    category: 'auth',
    test: 'local',
    fields: [
      pub('webClientId', ['GOOGLE_WEB_CLIENT_ID', 'NEXT_PUBLIC_GOOGLE_CLIENT_ID']),
      pub('iosClientId', ['GOOGLE_IOS_CLIENT_ID', 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID'], {
        required: false,
      }),
      pub('androidClientId', ['GOOGLE_ANDROID_CLIENT_ID', 'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID'], {
        required: false,
      }),
      secret('clientSecret', ['GOOGLE_CLIENT_SECRET'], { required: false }),
    ],
  },
  'auth.apple': {
    id: 'auth.apple',
    category: 'auth',
    test: 'local',
    fields: [
      pub('teamId', ['APPLE_TEAM_ID'], { maxLength: 16 }),
      pub('keyId', ['APPLE_KEY_ID'], { maxLength: 16 }),
      pub('serviceId', ['APPLE_SERVICE_ID'], { maxLength: 128 }),
      secret('privateKey', ['APPLE_PRIVATE_KEY'], { format: 'multiline', maxLength: 4096 }),
    ],
  },
  // ---------- Xabarlar ----------
  'messaging.telegram': {
    id: 'messaging.telegram',
    category: 'messaging',
    test: 'remote',
    fields: [
      pub('botName', ['TELEGRAM_BOT_NAME', 'NEXT_PUBLIC_TELEGRAM_BOT_NAME'], { maxLength: 64 }),
      secret('botToken', ['TELEGRAM_BOT_TOKEN'], { maxLength: 128 }),
    ],
  },
  'email.smtp': {
    id: 'email.smtp',
    category: 'email',
    test: 'remote',
    fields: [
      pub('host', ['SMTP_HOST'], { format: 'host', maxLength: 253 }),
      pub('port', ['SMTP_PORT'], { format: 'port', default: '587', maxLength: 5 }),
      pub('user', ['SMTP_USER'], { maxLength: 254 }),
      secret('password', ['SMTP_PASSWORD']),
      pub('from', ['SMTP_FROM', 'MAIL_FROM'], { required: false, maxLength: 254 }),
    ],
  },
  'push.expo': {
    id: 'push.expo',
    category: 'push',
    test: 'remote',
    fields: [secret('accessToken', ['EXPO_ACCESS_TOKEN'], { showLast4: true })],
  },
  'security.turnstile': {
    id: 'security.turnstile',
    category: 'security',
    test: 'remote',
    fields: [
      pub('siteKey', ['TURNSTILE_SITE_KEY', 'NEXT_PUBLIC_TURNSTILE_SITE_KEY'], { maxLength: 128 }),
      secret('secretKey', ['TURNSTILE_SECRET_KEY'], { maxLength: 128 }),
    ],
  },
  // ---------- Faqat server (o'qish) ----------
  'storage.media': {
    id: 'storage.media',
    category: 'storage',
    readOnly: true,
    test: 'none',
    fields: [
      pub('endpoint', ['S3_ENDPOINT'], { format: 'url' }),
      pub('bucket', ['S3_BUCKET_MEDIA']),
      secret('accessKeyId', ['S3_ACCESS_KEY_ID']),
      secret('secretAccessKey', ['S3_SECRET_ACCESS_KEY']),
    ],
  },
  'storage.backups': {
    id: 'storage.backups',
    category: 'storage',
    readOnly: true,
    test: 'none',
    fields: [
      pub('bucket', ['BACKUP_R2_BUCKET', 'S3_BUCKET_BACKUPS']),
      secret('accessKeyId', ['BACKUP_R2_ACCESS_KEY_ID']),
      secret('secretAccessKey', ['BACKUP_R2_SECRET_ACCESS_KEY']),
    ],
  },
  'infra.database': {
    id: 'infra.database',
    category: 'infra',
    readOnly: true,
    test: 'none',
    fields: [secret('databaseUrl', ['DATABASE_URL']), secret('redisUrl', ['REDIS_URL'])],
  },
  'infra.keys': {
    id: 'infra.keys',
    category: 'infra',
    readOnly: true,
    test: 'none',
    fields: [
      secret('jwtAccessSecret', ['JWT_ACCESS_SECRET']),
      secret('jwtRefreshSecret', ['JWT_REFRESH_SECRET']),
      secret('otpSecret', ['OTP_SECRET']),
      secret('fieldEncryptionKeys', ['FIELD_ENCRYPTION_KEYS']),
      secret('cdnSigningSecret', ['CDN_SIGNING_SECRET']),
    ],
  },
} as const satisfies Record<string, IntegrationDef>;

export type IntegrationId = keyof typeof INTEGRATIONS;
export const INTEGRATION_IDS = Object.keys(INTEGRATIONS) as IntegrationId[];
export type IntegrationFieldKey<I extends IntegrationId> =
  (typeof INTEGRATIONS)[I]['fields'][number]['key'];
/** Hal qilingan (deshifrlangan) konfiguratsiya: maydon → qiymat (yo'q bo'lsa `undefined`). */
export type IntegrationConfig<I extends IntegrationId> = {
  readonly [K in IntegrationFieldKey<I>]?: string;
};

export function isIntegrationId(v: string): v is IntegrationId {
  return Object.prototype.hasOwnProperty.call(INTEGRATIONS, v);
}

export function integrationDef(id: IntegrationId): IntegrationDef {
  return INTEGRATIONS[id] as IntegrationDef;
}

/** Bir maydon qiymatini tekshirish sxemasi (formatga ko'ra). Bo'sh satr qabul qilinmaydi — tozalash `clear` orqali. */
export function integrationFieldSchema(f: IntegrationFieldDef): z.ZodType<string> {
  const max = f.maxLength ?? 512;
  const base = z.string().trim().min(1).max(max);
  switch (f.format) {
    case 'email':
      return base.pipe(z.string().email());
    case 'url':
      return base.pipe(
        z
          .string()
          .url()
          .regex(/^https?:\/\//i, 'http(s) URL'),
      );
    case 'host':
      return base.pipe(z.string().regex(/^[a-z0-9.-]+$/i, 'host'));
    case 'port':
      return base.pipe(
        z
          .string()
          .regex(/^\d{1,5}$/)
          .refine((v) => Number(v) >= 1 && Number(v) <= 65535, 'port'),
      );
    case 'list':
      return base.pipe(z.string().regex(/^[\w.:/\- ,]+$/, 'list'));
    case 'select':
      return base.pipe(z.enum((f.options ?? []) as [string, ...string[]]));
    case 'multiline':
      return z
        .string()
        .min(1)
        .max(max)
        .refine((v) => v.trim().length > 0, 'empty');
    default:
      // Bir qatorli qiymat: boshqaruv belgilarisiz.
      return base.pipe(z.string().regex(/^[^\u0000-\u001f\u007f]+$/, 'control characters'));
  }
}

// ---------- API kontraktlari ----------

export const INTEGRATION_SOURCES = ['db', 'env', 'default', 'none'] as const;
export type IntegrationSource = (typeof INTEGRATION_SOURCES)[number];

export const integrationFieldStatusSchema = z.object({
  key: z.string(),
  kind: z.enum(INTEGRATION_FIELD_KINDS),
  format: z.enum(INTEGRATION_FIELD_FORMATS),
  required: z.boolean(),
  options: z.array(z.string()).optional(),
  configured: z.boolean(),
  source: z.enum(INTEGRATION_SOURCES),
  /** Faqat `public` maydonlar uchun ochiq qiymat. Sirlar uchun doim `null`. */
  value: z.string().nullable(),
  /** Faqat `showLast4` sirlar uchun (oxirgi 4 belgi). */
  last4: z.string().nullable(),
  updatedAt: z.string().nullable(),
  updatedBy: z.string().nullable(),
});
export type IntegrationFieldStatus = z.infer<typeof integrationFieldStatusSchema>;

export const INTEGRATION_TEST_CODES = [
  'OK',
  'NOT_CONFIGURED',
  'NOT_SUPPORTED',
  'INVALID_CONFIG',
  'AUTH_FAILED',
  'TIMEOUT',
  'NETWORK_ERROR',
  'UPSTREAM_ERROR',
] as const;
export type IntegrationTestCode = (typeof INTEGRATION_TEST_CODES)[number];

export const integrationTestResultSchema = z.object({
  ok: z.boolean(),
  code: z.enum(INTEGRATION_TEST_CODES),
  /** Sirsiz qisqa izoh (masalan HTTP status, bot nomi). Provayder javobi tanasi hech qachon qaytarilmaydi. */
  detail: z.string().max(200).nullable(),
  latencyMs: z.number().int().nullable(),
  at: z.string(),
});
export type IntegrationTestResult = z.infer<typeof integrationTestResultSchema>;

export const integrationStatusSchema = z.object({
  id: z.string(),
  category: z.enum(INTEGRATION_CATEGORIES),
  readOnly: z.boolean(),
  fourEyes: z.boolean(),
  test: z.enum(['remote', 'local', 'none']),
  /** Barcha majburiy maydonlar bor. */
  configured: z.boolean(),
  /** `db` — hammasi seyfdan, `env` — hammasi env'dan, `mixed`, `none`. */
  source: z.enum(['db', 'env', 'mixed', 'none']),
  fields: z.array(integrationFieldStatusSchema),
  lastTest: integrationTestResultSchema.nullable(),
  updatedAt: z.string().nullable(),
  updatedBy: z.string().nullable(),
  pendingApproval: z
    .object({ id: z.string(), requestedAt: z.string(), requestedBy: z.string() })
    .nullable(),
});
export type IntegrationStatus = z.infer<typeof integrationStatusSchema>;

/**
 * PUT /admin/integrations/:id — faqat yuborilgan maydonlar o'zgaradi; `clear` — seyfdagi qiymatni o'chirish
 * (env zaxirasiga qaytadi). Javob: 200 `{ applied: true, integration }` yoki to'lov provayderlari uchun
 * 202 `{ approvalRequired: true, approvalRequest }`.
 */
export const integrationUpdateSchema = z
  .object({
    values: z.record(z.string(), z.string().max(8192)).default({}),
    clear: z.array(z.string().max(64)).max(32).default([]),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((v) => Object.keys(v.values).length + v.clear.length > 0, {
    message: "Hech narsa o'zgartirilmadi",
  });
export type IntegrationUpdate = z.input<typeof integrationUpdateSchema>;

export const integrationHistoryEntrySchema = z.object({
  id: z.string(),
  action: z.string(),
  actorUserId: z.string().nullable(),
  at: z.string(),
  changedFields: z.array(z.string()),
  clearedFields: z.array(z.string()),
  approvalRequestId: z.string().nullable(),
  testCode: z.string().nullable(),
});
export type IntegrationHistoryEntry = z.infer<typeof integrationHistoryEntrySchema>;
