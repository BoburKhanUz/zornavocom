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
  /** Admin kontent (W4): moderator elementni necha daqiqaga qulflaydi (claim). */
  moderation_lock_minutes: { schema: z.number().int().min(1).max(240), default: 15, public: false },
  /** Maxfiylik so'rovlari (eksport/o'chirish) SLA, kunlarda. */
  privacy_request_sla_days: { schema: z.number().int().min(1).max(90), default: 30, public: false },
  /** Moderatsiyada audio tinglash havolasi amal qilish muddati (soniya). */
  moderation_preview_ttl_sec: { schema: z.number().int().min(30).max(900), default: 120, public: false },
  /** Admin "view-as" (faqat o'qish) sessiyasi davomiyligi, daqiqalarda. */
  impersonation_minutes: { schema: z.number().int().min(5).max(120), default: 30, public: false },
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
