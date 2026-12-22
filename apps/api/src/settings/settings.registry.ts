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
  /** Worker: yuklangan media tekshiruvi chegaralari (ffprobe bo'yicha). Oshsa fayl rad etiladi. */
  media_processing_limits: {
    schema: z.object({
      minAudioDurationSec: z.number().int().min(1).max(600),
      maxAudioDurationSec: z.number().int().min(10).max(4 * 3600),
      maxVideoDurationSec: z.number().int().min(10).max(4 * 3600),
      /** Asl fayl bitreyti (kbps) — 24 bit / 192 kHz stereo WAV ~9216 kbps. */
      maxAudioBitrateKbps: z.number().int().min(64).max(20_000),
      maxVideoBitrateKbps: z.number().int().min(500).max(200_000),
      maxVideoHeight: z.number().int().min(240).max(4320),
      /** Muqova minimal tomoni (px) va maksimal piksel soni (dekompressiya bombasidan himoya). */
      minCoverSidePx: z.number().int().min(64).max(3000),
      maxImagePixels: z.number().int().min(1_000_000).max(200_000_000),
    }),
    default: {
      minAudioDurationSec: 1,
      maxAudioDurationSec: 3600,
      maxVideoDurationSec: 1800,
      maxAudioBitrateKbps: 10_000,
      maxVideoBitrateKbps: 60_000,
      maxVideoHeight: 2160,
      minCoverSidePx: 640,
      maxImagePixels: 64_000_000,
    },
    public: false,
  },
  /** Ovoz balandligi normallashtirish maqsadi (LUFS, EBU R128) — pleyer gain metama'lumoti uchun. */
  loudness_target_lufs: { schema: z.number().min(-30).max(-5), default: -14, public: true },
  /**
   * Bildirishnomalar uchun sokin soatlar (mahalliy vaqt): marketing/reliz push'lari shu oraliqda yuborilmaydi,
   * oraliq tugagach yuboriladi. Tranzaksion xabarlar (to'lov, xavfsizlik) bunga bo'ysunmaydi.
   */
  notification_quiet_hours: {
    schema: z.object({
      enabled: z.boolean(),
      start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      timezone: z.string().min(1).max(64),
    }),
    default: { enabled: true, start: '22:00', end: '08:00', timezone: 'Asia/Tashkent' },
    public: false,
  },
  /** Reliz bildirishnomalari: obunachilar shuncha-shunchadan bo'laklarda qayta ishlanadi. */
  release_fanout_chunk_size: { schema: z.number().int().min(100).max(5000), default: 1000, public: false },
  /** Akkauntni o'chirish so'rovi shuncha kundan keyin bajariladi (foydalanuvchi bekor qilishi mumkin bo'lgan muddat). */
  account_deletion_grace_days: { schema: z.number().int().min(0).max(60), default: 14, public: true },
  /** play_events jonli saqlanadigan oylar (keyin partitsiya arxivlanadi va DROP qilinadi, docs/DB.md §4). */
  play_events_hot_months: { schema: z.number().int().min(13).max(60), default: 13, public: false },
  /** Saqlash muddatlari (docs/DB.md §5a). Worker `retention` vazifasi har kuni qo'llaydi. */
  retention_policy: {
    schema: z.object({
      otpCodesDays: z.number().int().min(1).max(365),
      smsLogsDays: z.number().int().min(30).max(3650),
      paymentRawPayloadDays: z.number().int().min(30).max(3650),
      notificationsDays: z.number().int().min(7).max(3650),
      /** Yuklanmay qolgan / tasdiqlanmagan fayllar (soat). */
      staleUploadHours: z.number().int().min(1).max(24 * 30),
      /** Ma'lumot eksporti arxivi (kun) — keyin maxfiy bucket'dan o'chiriladi. */
      dataExportDays: z.number().int().min(1).max(90),
    }),
    default: { otpCodesDays: 7, smsLogsDays: 90, paymentRawPayloadDays: 365, notificationsDays: 90, staleUploadHours: 48, dataExportDays: 7 },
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
