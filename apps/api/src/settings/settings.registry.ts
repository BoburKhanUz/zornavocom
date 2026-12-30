import { z } from 'zod';
import {
  APP_PROMO_DEFAULT,
  appPromoSchema,
  AUDIO_FEATURES_CONFIG_DEFAULT,
  AUDIO_QUALITIES,
  audioFeaturesConfigSchema,
  HOME_SECTION_TYPES,
  OQIM_ACCESS_MODES,
  OQIM_CONFIG_DEFAULT,
  type OqimAccessMode,
  oqimConfigSchema,
  SUPPORT_LIMITS,
  supportAttachmentLimitsSchema,
  type SupportAttachmentLimits,
  FOUR_EYES_SETTING_KEYS as SHARED_FOUR_EYES_SETTING_KEYS,
  PAYMENT_FEE_PROVIDERS,
  REVENUE_TAX_MODES,
  type PaymentFeeProvider,
  type RevenueTaxMode,
} from '@zornavo/shared';

import { PRESALE_SETTINGS } from '../presale/presale.settings';

const localized = z.record(z.string(), z.string());

/**
 * Barcha sozlamalar ro'yxati: kalit → Zod sxema + default qiymat + ochiqmi.
 * Kod qiymatlarni faqat shu yerdan (SettingsService orqali) o'qiydi; admin panel `settings` jadvalini o'zgartiradi.
 */
export const SETTINGS = {
  /** Bepul foydalanuvchi soatiga necha marta keyingisiga o'ta oladi. 0 — cheksiz. `all_free_mode` ustun. */
  free_skip_limit_per_hour: { schema: z.number().int().min(0), default: 6, public: true },
  /**
   * Bepul tarif: albom, pleylist va "Yoqqanlar"da trekni tanlab bo'lmaydi — to'plam aralash (shuffle) ijro etiladi,
   * "bittasini takrorlash" o'chiq. Qidiruv va bitta trek sahifasi tanlangan trekni ijro etadi. `all_free_mode` ustun.
   */
  free_shuffle_only: { schema: z.boolean(), default: true, public: true },
  /** Xush kelibsiz sinov: yangi foydalanuvchiga N kun bepul Premium (karta talab qilinmaydi). 0 — o'chiq. */
  welcome_trial_days: { schema: z.number().int().min(0).max(365), default: 30, public: true },
  /** Sinov tugashidan necha kun oldin eslatma (har biri bir marta). */
  welcome_trial_reminder_days: {
    schema: z.array(z.number().int().min(1).max(30)).max(5),
    default: [3, 1] as number[],
    public: false,
  },
  /** Tinglash necha soniyadan keyin hisoblanadi. */
  min_play_seconds: { schema: z.number().int().min(1).max(600), default: 30, public: true },
  ads_enabled: { schema: z.boolean(), default: false, public: true },
  /** "Hamma bepul" rejimi: Premium imkoniyatlari hammaga ochiq. */
  all_free_mode: { schema: z.boolean(), default: true, public: true },
  /** Har nechta trekdan keyin reklama. */
  ad_frequency_tracks: { schema: z.number().int().min(1), default: 3, public: false },
  /** Video pre-roll (W34): har nechta (o'zimizda joylashgan) klip ijrosidan keyin reklama. 0 — video reklama o'chirilgan. */
  video_ad_every_n_views: { schema: z.number().int().min(0).max(100), default: 3, public: false },
  /** Pre-roll'ni necha soniyadan keyin o'tkazib yuborish mumkin (platforma chegarasi; kreativ kamroq bera oladi). */
  video_ad_skippable_after_sec: {
    schema: z.number().int().min(0).max(60),
    default: 5,
    public: false,
  },
  /** Video kreativ maksimal davomiyligi (s) — worker uzunroq faylni rad etadi. */
  video_ad_max_duration_sec: {
    schema: z.number().int().min(5).max(180),
    default: 60,
    public: false,
  },
  /** Video kreativ fayli maksimal hajmi (MB) — admin yuklash bileti berilmaydi. */
  video_ad_max_upload_mb: { schema: z.number().int().min(1).max(200), default: 100, public: false },
  platform_share_bps: { schema: z.number().int().min(0).max(10000), default: 3000, public: false },
  /** Platforma ulushi oshishidan necha kun oldin sherikka xabar beriladi (qonun bo'yicha kamida 30). */
  platform_share_notice_days: {
    schema: z.number().int().min(30).max(180),
    default: 30,
    public: false,
  },
  /**
   * To'lov tizimlari komissiyasi (bps) — har to'lovdan 70/30 bo'linishidan oldin ushlanadi. Aniq foiz shartnomadan;
   * 0 — kiritilmagan. Daromad tan olinganda (sinxronlashda) qo'llanadi, tan olingan bo'laklar o'zgarmaydi.
   */
  payment_fees_bps: {
    schema: z.object(
      Object.fromEntries(
        PAYMENT_FEE_PROVIDERS.map((p) => [p, z.number().int().min(0).max(5000).default(0)]),
      ) as Record<PaymentFeeProvider, z.ZodDefault<z.ZodNumber>>,
    ),
    default: Object.fromEntries(PAYMENT_FEE_PROVIDERS.map((p) => [p, 0])) as Record<
      PaymentFeeProvider,
      number
    >,
    public: false,
  },
  /** Tushum solig'i: `vat_included` — QQS narx ichida (summa×r/(1+r)), `turnover` — aylanma solig'i (summa×r). */
  revenue_tax: {
    schema: z.object({
      mode: z.enum(REVENUE_TAX_MODES),
      bps: z.number().int().min(0).max(5000),
    }),
    default: { mode: 'none' as const, bps: 0 } as { mode: RevenueTaxMode; bps: number },
    public: false,
  },
  payout_min_amount_minor: { schema: z.number().int().min(0), default: 10_000_000, public: false },
  subscription_grace_days: { schema: z.number().int().min(0).max(30), default: 3, public: false },
  /** Bepul foydalanuvchi davr ichida yuklab oladigan ringtonlar soni (0 — faqat Premium). Premium — cheksiz. */
  ringtone_free_downloads: { schema: z.number().int().min(0).max(1000), default: 3, public: true },
  /** Ringtonlar limiti davri (kun, sirpanuvchi oyna). */
  ringtone_free_period_days: {
    schema: z.number().int().min(1).max(365),
    default: 30,
    public: true,
  },
  offline_requires_premium: { schema: z.boolean(), default: true, public: true },
  free_max_quality: { schema: z.enum(AUDIO_QUALITIES), default: 'normal' as const, public: true },
  premium_max_quality: { schema: z.enum(AUDIO_QUALITIES), default: 'high' as const, public: true },
  maintenance_mode: {
    schema: z.object({ enabled: z.boolean(), message: localized.optional() }),
    default: { enabled: false } as { enabled: boolean; message?: Record<string, string> },
    public: true,
  },
  /**
   * Mehmonlarga kirish ("faqat akkaunt bilan"), web sayt va mobil ilova uchun alohida. `false` — kirmagan foydalanuvchi
   * hech narsani ko'ra olmaydi (bosh sahifa, qidiruv, chartlar, artist/albom/pleylist/trek/presale sahifalari, ulashish
   * havolalari): faqat kirish/ro'yxatdan o'tish va huquqiy sahifalar. API ham `401 LOGIN_REQUIRED` qaytaradi
   * (GuestAccessGuard, doira `X-Client-Platform` sarlavhasidan; yo'q bo'lsa — web).
   */
  guest_access_web: { schema: z.boolean(), default: true, public: true },
  guest_access_mobile: { schema: z.boolean(), default: true, public: true },
  /** Saytda telefon foydalanuvchisiga "Ilovani yuklab oling" taklifi: do'kon havolalari, chiziq va oyna (alohida yoqiladi). */
  app_promo: { schema: appPromoSchema, default: APP_PROMO_DEFAULT, public: true },
  /** SMS provayderlar tartibi (bo'sh bo'lsa SMS_PROVIDERS env ishlatiladi). */
  sms_providers_order: { schema: z.array(z.string()), default: [] as string[], public: false },
  /** Kunlik SMS soni chegarasi (budjet). Oshsa SMS yuborilmaydi va alert yoziladi. 0 — umuman yuborilmaydi. */
  sms_daily_budget: {
    schema: z.number().int().min(0).max(1_000_000),
    default: 5000,
    public: false,
  },
  /**
   * SMS matn siyosati (narx): `normalizeApostrophes` — o'zbek apostroflari (ʻ ʼ ‘ ’) ASCII ' ga (GSM-7, 160 belgi);
   * `forceLatinOtp` — OTP kirill lokallarda ham lotincha (docs/SMS.md).
   */
  sms_text_policy: {
    schema: z.object({ normalizeApostrophes: z.boolean(), forceLatinOtp: z.boolean() }),
    default: { normalizeApostrophes: true, forceLatinOtp: true },
    public: false,
  },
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
  /**
   * Admin panelda muhim amal oldidan (pul, huquqlar, kalitlar, sozlamalar) parol yoki 2FA kodini qayta so'rash.
   * Egasining qarori: o'chiq. Akkauntning o'z himoyasi (2FA, parol, kirish usullari) va studiya/tinglovchiga ta'sir qilmaydi.
   */
  admin_step_up_enabled: { schema: z.boolean(), default: false, public: false },
  /** Kirish kodi avval Telegram botga (raqamini botda tasdiqlaganlarga), kelmasa — SMS. */
  otp_telegram_first: { schema: z.boolean(), default: true, public: true },
  /** San'atkorga har dushanba o'tgan hafta hisoboti (tinglashlar, obunachilar, balans). */
  artist_weekly_report_enabled: { schema: z.boolean(), default: true, public: false },
  /** Turnstile: off | auto (IP chegarasidan oshganda) | always. */
  otp_captcha_mode: {
    schema: z.enum(['off', 'auto', 'always']),
    default: 'auto' as 'off' | 'auto' | 'always',
    public: true,
  },
  /** auto rejimda: IP bo'yicha soatiga shuncha so'rovdan keyin captcha talab qilinadi. */
  otp_captcha_ip_threshold: { schema: z.number().int().min(0), default: 3, public: false },
  /** Ruxsat etilgan telefon prefikslari. */
  otp_allowed_phone_prefixes: { schema: z.array(z.string()), default: ['+998'], public: false },
  password_max_failed_attempts: { schema: z.number().int().min(3), default: 5, public: false },
  /** Admin marshrutlari (/admin/*) faqat ip_allowlist (scope=admin) dagi IP'lardan. Ro'yxat bo'sh bo'lsa cheklov yo'q. */
  admin_ip_allowlist_enabled: { schema: z.boolean(), default: false, public: false },
  /** Email havolalari (tasdiqlash, parolni tiklash, email almashtirish): muddatlar va yuborish cheklovlari. */
  auth_email_limits: {
    schema: z.object({
      verifyTtlHours: z.number().int().min(1).max(168),
      resetTtlMinutes: z.number().int().min(5).max(60),
      changeTtlMinutes: z.number().int().min(10).max(1440),
      resendCooldownSec: z.number().int().min(30).max(3600),
      perEmailPerHour: z.number().int().min(1).max(10),
      perIpPerHour: z.number().int().min(1).max(200),
    }),
    default: {
      verifyTtlHours: 24,
      resetTtlMinutes: 30,
      changeTtlMinutes: 60,
      resendCooldownSec: 60,
      perEmailPerHour: 5,
      perIpPerHour: 20,
    },
    public: false,
  },
  // ---------- Tinglovchi: kutubxona, pleyer, offline, izohlar, maxfiylik ----------
  /** Bitta pleylistdagi maksimal treklar soni. */
  playlist_max_tracks: {
    schema: z.number().int().min(1).max(100_000),
    default: 10_000,
    public: true,
  },
  /** Bitta foydalanuvchi yaratishi mumkin bo'lgan pleylistlar soni. */
  playlist_max_per_user: {
    schema: z.number().int().min(1).max(100_000),
    default: 1_000,
    public: true,
  },
  /** Offline: bitta akkaunt nechta qurilmada yuklab olishi mumkin. */
  offline_max_devices: { schema: z.number().int().min(1).max(20), default: 3, public: true },
  /** Offline litsenziya muddati (kun) — keyin ilova onlayn qayta tekshiradi. */
  offline_license_days: { schema: z.number().int().min(1).max(90), default: 30, public: true },
  /** Offline: mobil ilova shu oraliqda (kun) onlayn qayta tekshirmasa offline ijro to'xtaydi (bekor qilingan obuna/qurilma tezroq aniqlanadi). */
  offline_recheck_days: { schema: z.number().int().min(1).max(90), default: 7, public: true },
  /** Bitta qurilmadagi maksimal offline treklar. */
  offline_max_tracks_per_device: {
    schema: z.number().int().min(1).max(100_000),
    default: 10_000,
    public: true,
  },
  /** Bitta foydalanuvchi soatiga yozishi mumkin bo'lgan izohlar. */
  comment_rate_limit_per_hour: {
    schema: z.number().int().min(1).max(1000),
    default: 30,
    public: false,
  },
  /** So'kinish filtri: taqiqlangan so'zlar (kichik harfda, butun so'z bo'yicha). */
  comment_blocked_words: {
    schema: z.array(z.string().min(2).max(64)).max(5000),
    default: [] as string[],
    public: false,
  },
  /** Filtrga tushgan izoh: `pending` — moderatsiyaga, `reject` — rad etiladi. */
  comment_profanity_action: {
    schema: z.enum(['pending', 'reject']),
    default: 'pending' as 'pending' | 'reject',
    public: false,
  },
  /** Barcha izohlar avval moderatsiyadan o'tadi. */
  comment_premoderation: { schema: z.boolean(), default: false, public: false },
  /** Bitta foydalanuvchi bitta trekni soatiga shundan ko'p hisoblangan tinglasa — firibgarlik belgisi. */
  play_fraud_max_repeats_per_hour: {
    schema: z.number().int().min(1).max(1000),
    default: 12,
    public: false,
  },
  /** Shaxsiy seans necha soatdan keyin avtomatik o'chadi. */
  private_session_hours: { schema: z.number().int().min(1).max(72), default: 6, public: true },
  /** Akkauntni o'chirish so'rovi necha kundan keyin bajariladi (shu muddatda bekor qilish mumkin). */
  account_deletion_grace_days: {
    schema: z.number().int().min(0).max(60),
    default: 14,
    public: true,
  },
  /** Ma'lumot eksporti so'rovlari orasidagi minimal vaqt (soat). */
  data_export_cooldown_hours: {
    schema: z.number().int().min(0).max(720),
    default: 24,
    public: false,
  },
  /** Parol ham telefon ham bog'lanmagan (faqat Google/Apple/Telegram) akkaunt: qayta kirgandan keyin shuncha daqiqa ichida o'chirish tasdiqlanadi. */
  account_deletion_relogin_minutes: {
    schema: z.number().int().min(1).max(60),
    default: 10,
    public: false,
  },
  /** Qo'llab-quvvatlash: bitta foydalanuvchining kunlik yangi murojaatlari va bir vaqtdagi ochiq murojaatlari chegarasi. */
  support_tickets_per_day: { schema: z.number().int().min(1).max(100), default: 5, public: false },
  support_open_tickets_max: {
    schema: z.number().int().min(1).max(100),
    default: 10,
    public: false,
  },
  /** Murojaat ilovalari: hajm, soni va ruxsat etilgan turlar (klientlar `GET /support/limits` orqali oladi). */
  support_attachment_limits: {
    schema: supportAttachmentLimitsSchema,
    default: {
      maxBytes: SUPPORT_LIMITS.attachmentMaxBytes,
      maxCount: SUPPORT_LIMITS.attachmentsMax,
      types: [...SUPPORT_LIMITS.attachmentTypes],
    } as SupportAttachmentLimits,
    public: true,
  },

  // ----- Username (ommaviy @nom) -----
  /** Username o'zgartirishlar orasidagi minimal muddat (kun). 0 — cheklovsiz. Birinchi o'rnatish cheklanmaydi. */
  username_change_cooldown_days: {
    schema: z.number().int().min(0).max(365),
    default: 30,
    public: true,
  },
  /** Eski username shuncha kun eski egasiga band va yangi profilga yo'naltiriladi, keyin bo'shaydi. */
  username_release_days: { schema: z.number().int().min(0).max(365), default: 14, public: true },
  /** Qo'shimcha band nomlar (shared `RESERVED_USERNAMES` ga qo'shimcha). */
  username_reserved_extra: {
    schema: z.array(z.string().max(64)).max(5000),
    default: [] as string[],
    public: false,
  },
  /** Taqiqlangan bo'laklar (so'kinish va h.k.) — nom ichida uchrasa rad etiladi. */
  username_blocked_words: {
    schema: z.array(z.string().max(64)).max(5000),
    default: [] as string[],
    public: false,
  },
  /** Bandlikni tekshirish: bitta foydalanuvchi daqiqasiga shuncha so'rov. */
  username_availability_per_minute: {
    schema: z.number().int().min(1).max(600),
    default: 30,
    public: false,
  },

  // ----- 2FA zaxira kodlari -----
  /** 2FA yoqilganda / qayta yaratilganda beriladigan bir martalik zaxira kodlar soni. */
  mfa_recovery_code_count: { schema: z.number().int().min(5).max(20), default: 10, public: false },
  /** Qolgan zaxira kodlar shundan kam bo'lsa klient yangilashni taklif qiladi. */
  mfa_recovery_low_threshold: {
    schema: z.number().int().min(0).max(20),
    default: 3,
    public: false,
  },

  /** Shikoyatlar: bitta foydalanuvchining soatlik shikoyatlari chegarasi. */
  reports_per_hour: { schema: z.number().int().min(1).max(500), default: 20, public: false },

  // ----- Kashfiyot (qidiruv, bosh sahifa, chartlar, tavsiyalar) -----
  /** Hudud aniqlanmasa (CF-IPCountry yo'q) ishlatiladigan mamlakat — reliz hudud cheklovlari uchun. */
  default_territory: { schema: z.string().regex(/^[A-Z]{2}$/), default: 'UZ', public: false },
  /** Qidiruv: so'nggi qidiruvlar soni (Redis, foydalanuvchi bo'yicha) va sinonimlar (Meilisearch). */
  search_config: {
    schema: z.object({
      recentLimit: z.number().int().min(1).max(100),
      synonyms: z.record(z.string().max(60), z.array(z.string().max(60)).max(20)),
    }),
    default: {
      recentLimit: 20,
      synonyms: {
        rep: ['rap'],
        rap: ['rep'],
        'xip-xop': ['hip-hop', 'hiphop'],
        'hip-hop': ['xip-xop'],
        estrada: ['pop'],
        qoshiq: ["qo'shiq"],
        remiks: ['remix'],
        remix: ['remiks'],
      } as Record<string, string[]>,
    },
    public: false,
  },
  /** Bosh sahifa: bo'lim elementlari soni va `home_layout_sections` bo'sh bo'lsa standart tartib. */
  home_config: {
    schema: z.object({
      defaultLimit: z.number().int().min(1).max(50),
      defaultLayout: z.array(z.enum(HOME_SECTION_TYPES)).max(20),
      /** Trend: necha kunlik tinglashlar bo'yicha. */
      trendingDays: z.number().int().min(1).max(60),
    }),
    default: {
      defaultLimit: 12,
      defaultLayout: [
        'hero_banner',
        'premieres',
        'recommendations',
        'trending',
        'new_releases',
        'editorial_playlists',
        'charts',
        'artists',
        'genres',
        'moods',
      ] as (typeof HOME_SECTION_TYPES)[number][],
      trendingDays: 7,
    },
    public: false,
  },
  /** Chartlar: o'lcham va mamlakat chartlari ro'yxati. */
  charts_config: {
    schema: z.object({
      size: z.number().int().min(10).max(200),
      countries: z.array(z.string().regex(/^[A-Z]{2}$/)).max(20),
      genreCharts: z.boolean(),
    }),
    default: { size: 100, countries: ['UZ'], genreCharts: true },
    public: false,
  },
  /** Tavsiyalar: co-occurrence oynasi va chegaralar, Discover Weekly va radio. */
  recs_config: {
    schema: z.object({
      windowDays: z.number().int().min(1).max(365),
      minCooccurrence: z.number().int().min(1).max(100),
      neighbours: z.number().int().min(5).max(200),
      maxTracksPerUser: z.number().int().min(10).max(2000),
      discoverWeeklySize: z.number().int().min(5).max(100),
      radioMaxPerArtist: z.number().int().min(1).max(20),
    }),
    default: {
      windowDays: 90,
      minCooccurrence: 2,
      neighbours: 50,
      maxTracksPerUser: 200,
      discoverWeeklySize: 30,
      radioMaxPerArtist: 3,
    },
    public: false,
  },
  /**
   * Oqim (shaxsiy cheksiz oqim, docs/OQIM.md): to'plam hajmi, erta skip chegarasi, fikr-mulohaza og'irliklari,
   * xarakter → manba ulushlari, faoliyat/kayfiyat → tempo/energiya oraliqlari, til guruhlari, filtr bo'shatish tartibi.
   */
  /** Oqim kirish rejimi: premium (standart) | tuning_premium | all. `all_free_mode` ustun (amalda all). */
  oqim_access: {
    schema: z.enum(OQIM_ACCESS_MODES),
    default: 'premium' as OqimAccessMode,
    public: true,
  },
  oqim_config: { schema: oqimConfigSchema, default: OQIM_CONFIG_DEFAULT, public: false },
  /** Audio xususiyatlari tahlili (worker): bo'lak uzunligi, BPM yozish ishonchi, backfill bo'lagi. */
  audio_features_config: {
    schema: audioFeaturesConfigSchema,
    default: AUDIO_FEATURES_CONFIG_DEFAULT,
    public: false,
  },
  /** Admin kontent (W4): moderator elementni necha daqiqaga qulflaydi (claim). */
  moderation_lock_minutes: { schema: z.number().int().min(1).max(240), default: 15, public: false },
  /** Maxfiylik so'rovlari (eksport/o'chirish) SLA, kunlarda. */
  privacy_request_sla_days: { schema: z.number().int().min(1).max(90), default: 30, public: false },
  /** Moderatsiyada audio tinglash havolasi amal qilish muddati (soniya). */
  moderation_preview_ttl_sec: {
    schema: z.number().int().min(30).max(900),
    default: 120,
    public: false,
  },
  /** Admin "view-as" (faqat o'qish) sessiyasi davomiyligi, daqiqalarda. */
  impersonation_minutes: { schema: z.number().int().min(5).max(120), default: 30, public: false },

  // ----- Billing (apps/api/src/billing) -----
  /** Checkout'da ko'rsatiladigan/ruxsat etilgan provayderlar (env'da kalitlari ham bo'lishi kerak). */
  billing_enabled_providers: {
    schema: z.array(z.enum(['click', 'payme', 'uzum', 'card'])),
    default: ['payme', 'click', 'uzum', 'card'] as ('click' | 'payme' | 'uzum' | 'card')[],
    public: true,
  },
  /** Kutilayotgan (pending) to'lov necha daqiqadan keyin bekor qilinadi (Payme o'z tranzaksiyasini 12 soat ushlaydi). */
  billing_pending_payment_ttl_minutes: {
    schema: z.number().int().min(15).max(1440),
    default: 720,
    public: false,
  },
  /** Saqlangan karta bilan yechish: davr tugashidan necha soat oldin urinib ko'riladi. */
  billing_renewal_lead_hours: {
    schema: z.number().int().min(0).max(72),
    default: 12,
    public: false,
  },
  /** Muvaffaqiyatsiz avtomatik yechishdan keyingi qayta urinishlar oralig'i (soat), imtiyoz davri ichida. */
  billing_renewal_retry_hours: {
    schema: z.array(z.number().int().min(1).max(240)).max(10),
    default: [24, 48] as number[],
    public: false,
  },
  /** Karta saqlanmagan obunalar uchun eslatma: davr tugashidan necha kun oldin. */
  billing_renewal_reminder_days: {
    schema: z.number().int().min(0).max(14),
    default: 3,
    public: false,
  },
  /** Oila/Duo taklif havolasi amal qilish muddati (soat). */
  billing_invite_ttl_hours: {
    schema: z.number().int().min(1).max(720),
    default: 72,
    public: false,
  },
  /** Sinov muddati bir foydalanuvchiga faqat bir marta. */
  billing_trial_once_per_user: { schema: z.boolean(), default: true, public: false },
  /** To'lov provayderlarining xom payload'i necha kundan keyin tozalanadi (docs/DB.md 5a). */
  billing_raw_payload_retention_days: {
    schema: z.number().int().min(30).max(3650),
    default: 365,
    public: false,
  },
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
    default: {
      ikpuCode: '',
      packageCode: '',
      vatPercent: 12,
      title: { 'uz-Latn': 'ZoʻrNavo Premium obunasi', ru: 'Подписка ZoʻrNavo Premium' },
    } as {
      ikpuCode: string;
      packageCode: string;
      vatPercent: number;
      title: Record<string, string>;
    },
    public: false,
  },
  /** Worker: yuklangan media tekshiruvi chegaralari (ffprobe bo'yicha). Oshsa fayl rad etiladi. */
  media_processing_limits: {
    schema: z.object({
      minAudioDurationSec: z.number().int().min(1).max(600),
      maxAudioDurationSec: z
        .number()
        .int()
        .min(10)
        .max(4 * 3600),
      maxVideoDurationSec: z
        .number()
        .int()
        .min(10)
        .max(4 * 3600),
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
  release_fanout_chunk_size: {
    schema: z.number().int().min(100).max(5000),
    default: 1000,
    public: false,
  },
  /** Huquqiy hujjat (oferta, maxfiylik, shartnoma) yangi versiyasi kuchga kirishigacha minimal kunlar (Elektron tijorat qonuni 13²: ≥ 30). */
  legal_change_notice_days: {
    schema: z.number().int().min(30).max(365),
    default: 30,
    public: false,
  },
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
      staleUploadHours: z
        .number()
        .int()
        .min(1)
        .max(24 * 30),
      /** Ma'lumot eksporti arxivi (kun) — keyin maxfiy bucket'dan o'chiriladi. */
      dataExportDays: z.number().int().min(1).max(90),
    }),
    default: {
      otpCodesDays: 7,
      smsLogsDays: 90,
      paymentRawPayloadDays: 365,
      notificationsDays: 90,
      staleUploadHours: 48,
      dataExportDays: 7,
    },
    public: false,
  },
  // ----- Erta tinglash (presale) va oqim himoyasi: src/presale/presale.settings.ts -----
  ...PRESALE_SETTINGS,
} as const;

export type SettingKey = keyof typeof SETTINGS;

/**
 * To'rt ko'z (four-eyes) talab qilinadigan sozlamalar: `PUT /admin/settings/:key` darhol qo'llamaydi,
 * `approval_requests` yaratadi; boshqa admin tasdiqlagach qo'llanadi (FOUR_EYES_ACTIONS: `settings.update`).
 * Ro'yxat aniq: SMS budjeti va OTP himoyasi, narx/daromad, skip limiti, shuffle cheklovi, sinov muddati, reklama chastotasi, bepul rejim, mehmonlarga kirish.
 */
// Ro'yxat `@zornavo/shared` da — admin panel (mock ham) qaysi kalit darhol qo'llanishini shu yerdan biladi.
export const FOUR_EYES_SETTING_KEYS = SHARED_FOUR_EYES_SETTING_KEYS satisfies readonly SettingKey[];

export const requiresFourEyes = (key: SettingKey): boolean =>
  (FOUR_EYES_SETTING_KEYS as readonly string[]).includes(key);
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]['schema']>;

export const isSettingKey = (key: string): key is SettingKey =>
  Object.prototype.hasOwnProperty.call(SETTINGS, key);
