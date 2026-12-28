/**
 * Tinglovchi klientlari (web + mobil) uchun umumiy kelishuvlar:
 *  - funksiya bayroqlari (`GET /flags`) ro'yxati va standart qiymatlari;
 *  - ochiq sozlamalar (`GET /settings/public`) klient ko'rinishi;
 *  - ilova versiyasi talabi (`GET /app-version`) → yumshoq / majburiy yangilash qarori;
 *  - kayfiyatlar (`GET /moods`, `GET /moods/:id`) klient sxemasi;
 *  - tarixni tozalash va tinglash hodisalari paketi.
 */
import { z } from 'zod';
import { AUDIO_QUALITIES, PLAY_SOURCES } from '../enums';
import { DEVICE_PLATFORMS } from '../domain-enums';
import { clientGenreSchema } from './client';
import { APP_PROMO_DEFAULT, appPromoSchema } from './app-promo';
import { appVersionGateSchema, type AppVersionGate } from './admin-ops';

// =====================================================================
// Funksiya bayroqlari
// =====================================================================

/**
 * Tinglovchi ilovalarida tekshiriladigan bayroqlar. Bayroq javobda bo'lmasa (masalan admin uni o'chirib tashlagan
 * yoki `public` emas) — `default` ishlatiladi. Admin "Flags" sahifasida `enabled=false` qilinsa API bayroqni `false`
 * qaytaradi va funksiya ikkala klientda yashiriladi.
 */
export const LISTENER_FLAGS = {
  /** Chartlar sahifasi/ekrani. */
  'listener.charts': { default: true },
  /** Kayfiyatlar (mood) ro'yxati va sahifasi. */
  'listener.moods': { default: true },
  /** Pleyerdagi qo'shiq matni (lyrics). */
  'listener.lyrics': { default: true },
  /** Mobil: offline yuklab olish. */
  'listener.offline_downloads': { default: true },
  /** Bosh sahifadagi shaxsiy cheksiz oqim (katta play tugmasi). */
  'listener.oqim': { default: true },
} as const satisfies Record<string, { default: boolean }>;
export type ListenerFlagKey = keyof typeof LISTENER_FLAGS;
export const LISTENER_FLAG_KEYS = Object.keys(LISTENER_FLAGS) as ListenerFlagKey[];

/** `GET /flags` javobi: `{ flags: { key: boolean } }`. */
export const clientFlagsSchema = z.object({ flags: z.record(z.string(), z.boolean()).default({}) });
export type ClientFlags = z.infer<typeof clientFlagsSchema>;

/** Bayroq qiymati: serverdan kelgan bo'lsa — o'sha, aks holda ro'yxatdagi standart. */
export function resolveListenerFlag(
  flags: Record<string, boolean> | null | undefined,
  key: ListenerFlagKey,
): boolean {
  const v = flags?.[key];
  return typeof v === 'boolean' ? v : LISTENER_FLAGS[key].default;
}

// =====================================================================
// Ochiq sozlamalar (settings jadvalining public qismi)
// =====================================================================

const localizedText = z.record(z.string(), z.string());

/**
 * `GET /settings/public` — klientlar o'qiydigan qismi. Noma'lum kalitlar saqlanadi (passthrough), yetishmaganlari
 * API'dagi standart qiymat bilan to'ldiriladi (eski server bilan ham ishlaydi).
 */
export const clientPublicSettingsSchema = z
  .object({
    /** Bepul foydalanuvchi soatiga necha marta o'tkazib yubora oladi. 0 — cheksiz. */
    free_skip_limit_per_hour: z.number().int().min(0).catch(0).default(0),
    /** Tinglash necha soniyadan keyin hisoblanadi. */
    min_play_seconds: z.number().int().min(1).catch(30).default(30),
    ads_enabled: z.boolean().catch(false).default(false),
    all_free_mode: z.boolean().catch(false).default(false),
    offline_requires_premium: z.boolean().catch(true).default(true),
    /** Premium maksimal sifati (Premium sahifasidagi "N kbit/s" shu + AUDIO_QUALITY_KBPS dan). */
    premium_max_quality: z.enum(AUDIO_QUALITIES).catch('high').default('high'),
    /** Bepul tarif maksimal sifati (Premium taqqoslash jadvali). */
    free_max_quality: z.enum(AUDIO_QUALITIES).catch('normal').default('normal'),
    /** Bepul tarif: to'plamlarda faqat aralash ijro (taqqoslash jadvali; amaldagi huquq — entitlement `shuffleOnly`). */
    free_shuffle_only: z.boolean().catch(true).default(true),
    /** Xush kelibsiz Premium sinovi (kun). 0 — yo'q. */
    welcome_trial_days: z.number().int().min(0).catch(0).default(0),
    /** Oqim kirish rejimi (`premium` | `tuning_premium` | `all`). */
    oqim_access: z.enum(['premium', 'tuning_premium', 'all']).catch('premium').default('premium'),
    maintenance_mode: z
      .object({ enabled: z.boolean(), message: localizedText.optional() })
      .catch({ enabled: false })
      .default({ enabled: false }),
    /** Mehmonlar (kirmaganlar) web saytdan foydalana oladimi. `false` — faqat kirish/ro'yxatdan o'tish va huquqiy sahifalar. */
    guest_access_web: z.boolean().catch(true).default(true),
    /** Mehmonlar mobil ilovadan foydalana oladimi. `false` — ilova faqat kirish ekranini ko'rsatadi. */
    guest_access_mobile: z.boolean().catch(true).default(true),
    /** "Erta tinglash" (presale) yoqilganmi — klientlar kirish nuqtalarini (premyeralar, artist/reliz sahifasi) shu bilan ko'rsatadi. */
    presale_enabled: z.boolean().catch(false).default(false),
    /** Telegram orqali kirish va xabarlar boti (`@` siz). `null` — sozlanmagan. */
    telegram_bot: z.string().nullable().catch(null).default(null),
    /** Kirish kodi avval Telegram'ga yuboriladi (bot sozlangan bo'lsa) — klient shuni eslatadi. */
    otp_telegram_first: z.boolean().catch(false).default(false),
    /** Saytdagi "Ilovani yuklab oling" taklifi (do'kon havolalari bo'sh bo'lsa chiqmaydi). */
    app_promo: appPromoSchema.catch(APP_PROMO_DEFAULT).default(APP_PROMO_DEFAULT),
  })
  .passthrough();
export type ClientPublicSettings = z.infer<typeof clientPublicSettingsSchema>;
export const DEFAULT_PUBLIC_SETTINGS: ClientPublicSettings = clientPublicSettingsSchema.parse({});

/** Texnik ishlar xabari joriy tilda (bo'lmasa uz-Latn, keyin istalgan). Xabar yo'q bo'lsa — null. */
export function maintenanceMessage(
  settings: Pick<ClientPublicSettings, 'maintenance_mode'>,
  locale: string,
): string | null {
  const m = settings.maintenance_mode;
  if (!m.enabled) return null;
  const msg = m.message ?? {};
  return msg[locale] ?? msg['uz-Latn'] ?? Object.values(msg)[0] ?? null;
}

// =====================================================================
// Mehmonlarga kirish ("faqat akkaunt bilan")
// =====================================================================

/** "Faqat akkaunt bilan" sozlamasi doirasi: web sayt yoki mobil ilova (iOS + Android). */
export const GUEST_ACCESS_SCOPES = ['web', 'mobile'] as const;
export type GuestAccessScope = (typeof GUEST_ACCESS_SCOPES)[number];

/** API mehmon kirishi yopilganda qaytaradigan xato kodi (401). */
export const LOGIN_REQUIRED_CODE = 'LOGIN_REQUIRED';

/**
 * `X-Client-Platform` qiymati → doira. `ios` / `android` — mobil; qolgani (yo'q, `web`, noma'lum) — web
 * (brauzerlar sarlavhani qo'ymasa ham yopiq bo'lib qoladi — xavfsizroq tomon).
 */
export function guestAccessScopeOf(platform: string | null | undefined): GuestAccessScope {
  const v = (platform ?? '').trim().toLowerCase();
  return v === 'ios' || v === 'android' ? 'mobile' : 'web';
}

/** Mehmonlar shu doirada ilovadan foydalana oladimi (`guest_access_web` / `guest_access_mobile`). */
export function guestAccessAllowed(
  settings: Pick<ClientPublicSettings, 'guest_access_web' | 'guest_access_mobile'>,
  scope: GuestAccessScope,
): boolean {
  return scope === 'mobile'
    ? settings.guest_access_mobile !== false
    : settings.guest_access_web !== false;
}

// =====================================================================
// Ilova versiyasi
// =====================================================================

export const clientAppVersionGateSchema = appVersionGateSchema;
export type AppUpdateState = 'none' | 'soft' | 'force';

/**
 * Qaror:
 *  - `updateRequired` (versiya `minSupported` dan past) → majburiy;
 *  - admin `forceUpdate` belgilagan va yangi versiya bor → majburiy;
 *  - yangi versiya bor → yumshoq banner;
 *  - aks holda — hech narsa.
 */
export function appUpdateState(
  gate:
    Pick<AppVersionGate, 'updateRequired' | 'updateAvailable' | 'forceUpdate'> | null | undefined,
): AppUpdateState {
  if (!gate) return 'none';
  if (gate.updateRequired) return 'force';
  if (gate.updateAvailable) return gate.forceUpdate ? 'force' : 'soft';
  return 'none';
}

// =====================================================================
// Kayfiyatlar
// =====================================================================

export const clientMoodSchema = clientGenreSchema;
export type ClientMood = z.infer<typeof clientMoodSchema>;
// Kayfiyat tafsiloti (`clientMoodDetailSchema`) — `contracts/social-graph.ts`da (bitta manba).

// =====================================================================
// Tarix va tinglash hodisalari (klient tomoni)
// =====================================================================

export const clearHistoryResultSchema = z.object({ clearedAt: z.string() });
export type ClearHistoryResult = z.infer<typeof clearHistoryResultSchema>;

/**
 * Klient navbatida saqlanadigan tinglash hodisasi (`POST /plays` `{ events }` elementi). `clientEventId` va
 * `occurredAt` yaratilganda bir marta belgilanadi — qayta yuborishda o'zgarmaydi (server dublikatni sanamaydi).
 */
export const clientQueuedPlaySchema = z.object({
  clientEventId: z.string().uuid(),
  trackId: z.string().uuid(),
  occurredAt: z.string().datetime({ offset: true }),
  durationListenedMs: z
    .number()
    .int()
    .min(0)
    .max(24 * 3600_000),
  source: z.enum(PLAY_SOURCES),
  contextType: z
    .enum(['album', 'playlist', 'artist', 'radio', 'chart', 'search', 'queue', 'other'])
    .optional(),
  contextId: z.string().uuid().optional(),
  skipped: z.boolean(),
  quality: z.enum(AUDIO_QUALITIES).optional(),
  isOffline: z.boolean(),
  platform: z.enum(DEVICE_PLATFORMS).optional(),
  appVersion: z.string().max(40).optional(),
});
export type ClientQueuedPlay = z.infer<typeof clientQueuedPlaySchema>;

/** `POST /plays` javobi (listener.ts `playIngestResultSchema` bilan bir xil). */
export const clientPlayIngestResultSchema = z.object({
  accepted: z.number().int(),
  duplicates: z.number().int(),
  counted: z.number().int(),
  rejected: z
    .array(
      z.object({ index: z.number().int(), clientEventId: z.string().nullable(), code: z.string() }),
    )
    .default([]),
});
export type ClientPlayIngestResult = z.infer<typeof clientPlayIngestResultSchema>;

/** `429 SKIP_LIMIT_REACHED` xatosining `details` qismi. */
export const skipLimitDetailsSchema = z.object({
  retryAfterSec: z.number().int().min(0).catch(3600),
  limit: z.number().int().optional(),
});
export function skipLimitRetryMinutes(details: unknown): number {
  const r = skipLimitDetailsSchema.safeParse(details);
  const sec = r.success ? r.data.retryAfterSec : 3600;
  return Math.max(1, Math.ceil(sec / 60));
}
