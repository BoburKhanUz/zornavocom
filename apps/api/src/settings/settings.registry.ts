import { z } from 'zod';
import { AUDIO_QUALITIES } from '@zornavo/shared';

const localized = z.record(z.string(), z.string());

/**
 * Barcha sozlamalar ro'yxati: kalit → Zod sxema + default qiymat + ochiqmi.
 * Kod qiymatlarni faqat shu yerdan (SettingsService orqali) o'qiydi; admin panel `settings` jadvalini o'zgartiradi.
 */
export const SETTINGS = {
  /** Bepul foydalanuvchi soatiga necha marta keyingisiga o'ta oladi. 0 — cheksiz. */
  free_skip_limit_per_hour: { schema: z.number().int().min(0), default: 0, public: true },
  /** Tinglash necha soniyadan keyin hisoblanadi. */
  min_play_seconds: { schema: z.number().int().min(1).max(600), default: 30, public: true },
  ads_enabled: { schema: z.boolean(), default: false, public: true },
  /** "Hamma bepul" rejimi: Premium imkoniyatlari hammaga ochiq. */
  all_free_mode: { schema: z.boolean(), default: true, public: true },
  /** Har nechta trekdan keyin reklama. */
  ad_frequency_tracks: { schema: z.number().int().min(1), default: 3, public: false },
  platform_share_bps: { schema: z.number().int().min(0).max(10000), default: 3000, public: false },
  payout_min_amount_minor: { schema: z.number().int().min(0), default: 10_000_000, public: false },
  subscription_grace_days: { schema: z.number().int().min(0).max(30), default: 3, public: false },
  offline_requires_premium: { schema: z.boolean(), default: true, public: true },
  free_max_quality: { schema: z.enum(AUDIO_QUALITIES), default: 'normal' as const, public: true },
  premium_max_quality: { schema: z.enum(AUDIO_QUALITIES), default: 'high' as const, public: true },
  maintenance_mode: {
    schema: z.object({ enabled: z.boolean(), message: localized.optional() }),
    default: { enabled: false } as { enabled: boolean; message?: Record<string, string> },
    public: true,
  },
  /** SMS provayderlar tartibi (bo'sh bo'lsa SMS_PROVIDERS env ishlatiladi). */
  sms_providers_order: { schema: z.array(z.string()), default: [] as string[], public: false },
  /** Kunlik SMS soni chegarasi (budjet). Oshsa SMS yuborilmaydi va alert yoziladi. 0 — umuman yuborilmaydi. */
  sms_daily_budget: { schema: z.number().int().min(0).max(1_000_000), default: 5000, public: false },
  /** Chegaralar: noto'g'ri sozlama bilan cheklovlarni amalda o'chirib bo'lmaydi. */
  otp_limits: {
    schema: z.object({
      perPhonePerMinute: z.number().int().min(1).max(3),
      perPhonePerHour: z.number().int().min(1).max(20),
      perPhonePerDay: z.number().int().min(1).max(50),
      perIpPerHour: z.number().int().min(1).max(500),
      perDevicePerHour: z.number().int().min(1).max(30),
      maxAttempts: z.number().int().min(1).max(10),
      ttlSeconds: z.number().int().min(60).max(900),
    }),
    default: {
      perPhonePerMinute: 1,
      perPhonePerHour: 5,
      perPhonePerDay: 10,
      perIpPerHour: 20,
      perDevicePerHour: 5,
      maxAttempts: 5,
      ttlSeconds: 300,
    },
    public: false,
  },
  /** Turnstile: off | auto (IP chegarasidan oshganda) | always. */
  otp_captcha_mode: { schema: z.enum(['off', 'auto', 'always']), default: 'auto' as 'off' | 'auto' | 'always', public: true },
  /** auto rejimda: IP bo'yicha soatiga shuncha so'rovdan keyin captcha talab qilinadi. */
  otp_captcha_ip_threshold: { schema: z.number().int().min(0), default: 3, public: false },
  /** Ruxsat etilgan telefon prefikslari. */
  otp_allowed_phone_prefixes: { schema: z.array(z.string()), default: ['+998'], public: false },
  password_max_failed_attempts: { schema: z.number().int().min(3), default: 5, public: false },

  // ----- Billing (apps/api/src/billing) -----
  /** Checkout'da ko'rsatiladigan/ruxsat etilgan provayderlar (env'da kalitlari ham bo'lishi kerak). */
  billing_enabled_providers: {
    schema: z.array(z.enum(['click', 'payme', 'uzum', 'card'])),
    default: ['payme', 'click', 'uzum', 'card'] as ('click' | 'payme' | 'uzum' | 'card')[],
    public: true,
  },
  /** Kutilayotgan (pending) to'lov necha daqiqadan keyin bekor qilinadi (Payme o'z tranzaksiyasini 12 soat ushlaydi). */
  billing_pending_payment_ttl_minutes: { schema: z.number().int().min(15).max(1440), default: 720, public: false },
  /** Saqlangan karta bilan yechish: davr tugashidan necha soat oldin urinib ko'riladi. */
  billing_renewal_lead_hours: { schema: z.number().int().min(0).max(72), default: 12, public: false },
  /** Muvaffaqiyatsiz avtomatik yechishdan keyingi qayta urinishlar oralig'i (soat), imtiyoz davri ichida. */
  billing_renewal_retry_hours: { schema: z.array(z.number().int().min(1).max(240)).max(10), default: [24, 48] as number[], public: false },
  /** Karta saqlanmagan obunalar uchun eslatma: davr tugashidan necha kun oldin. */
  billing_renewal_reminder_days: { schema: z.number().int().min(0).max(14), default: 3, public: false },
  /** Oila/Duo taklif havolasi amal qilish muddati (soat). */
  billing_invite_ttl_hours: { schema: z.number().int().min(1).max(720), default: 72, public: false },
  /** Sinov muddati bir foydalanuvchiga faqat bir marta. */
  billing_trial_once_per_user: { schema: z.boolean(), default: true, public: false },
  /** To'lov provayderlarining xom payload'i necha kundan keyin tozalanadi (docs/DB.md 5a). */
  billing_raw_payload_retention_days: { schema: z.number().int().min(30).max(3650), default: 365, public: false },
  /**
   * Fiskal chek (OFD) uchun mahsulot ma'lumotlari: IKPU (MXIK, tasnif.soliq.uz), qadoq kodi, QQS foizi.
   * `ikpuCode` bo'sh — provayderga fiskal ma'lumot yuborilmaydi (chek `pending` qoladi).
   */
  billing_fiscal: {
    schema: z.object({
      ikpuCode: z.string().regex(/^(\d{17})?$/),
      packageCode: z.string().max(20),
      vatPercent: z.number().int().min(0).max(100),
      title: localized,
    }),
    default: { ikpuCode: '', packageCode: '', vatPercent: 12, title: { 'uz-Latn': 'Zornavo Premium obunasi', ru: 'Подписка Zornavo Premium' } } as {
      ikpuCode: string;
      packageCode: string;
      vatPercent: number;
      title: Record<string, string>;
    },
    public: false,
  },
} as const;

export type SettingKey = keyof typeof SETTINGS;

/**
 * To'rt ko'z (four-eyes) talab qilinadigan sozlamalar: `PUT /admin/settings/:key` darhol qo'llamaydi,
 * `approval_requests` yaratadi; boshqa admin tasdiqlagach qo'llanadi (FOUR_EYES_ACTIONS: `settings.update`).
 * Ro'yxat aniq: SMS budjeti va OTP himoyasi, narx/daromad, skip limiti, reklama chastotasi, bepul rejim.
 */
export const FOUR_EYES_SETTING_KEYS = [
  'sms_daily_budget',
  'sms_providers_order',
  'otp_captcha_mode',
  'otp_captcha_ip_threshold',
  'otp_limits',
  'otp_allowed_phone_prefixes',
  'password_max_failed_attempts',
  'free_skip_limit_per_hour',
  'ad_frequency_tracks',
  'ads_enabled',
  'all_free_mode',
  'platform_share_bps',
  'payout_min_amount_minor',
  'subscription_grace_days',
] as const satisfies readonly SettingKey[];

export const requiresFourEyes = (key: SettingKey): boolean => (FOUR_EYES_SETTING_KEYS as readonly string[]).includes(key);
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]['schema']>;

export const isSettingKey = (key: string): key is SettingKey => Object.prototype.hasOwnProperty.call(SETTINGS, key);
