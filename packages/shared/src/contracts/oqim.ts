/**
 * "Oqim" (ichki kod nomi; foydalanuvchiga ko'rinadigan nom faqat i18n kalitlarida — `oqim.title`) — bosh
 * sahifadagi bitta tugma bilan boshlanadigan shaxsiy cheksiz oqim. Kontrakt: sozlamalar (faoliyat, xarakter,
 * kayfiyat, til), sessiya to'plamlari, real vaqtdagi fikr-mulohaza (like/dislike/skip/complete/less), doimiy
 * "yoqmadi" ro'yxati va barcha sozlanadigan qiymatlar (`oqim_config` sozlamasi — admin tahrirlaydi).
 * Algoritm va cheklovlar: docs/OQIM.md.
 */
import { z } from 'zod';
import { trackSummarySchema } from '../schemas';

const uuid = z.string().uuid();
const e = encodeURIComponent;

// ---------------------------------------------------------------- sozlamalar guruhlari
/** Faoliyat (bittasi yoki hech biri). */
export const OQIM_ACTIVITIES = [
  'wake_up',
  'commute',
  'focus',
  'workout',
  'relax',
  'sleep',
  'celebration',
] as const;
export type OqimActivity = (typeof OQIM_ACTIVITIES)[number];
/** Xarakter (tanishlik): sevimlilar ↔ yangi kashfiyot ↔ mashhur. */
export const OQIM_FAMILIARITY = ['familiar', 'mixed', 'discover', 'popular'] as const;
export type OqimFamiliarity = (typeof OQIM_FAMILIARITY)[number];
/** Kayfiyat (bir nechtasi). */
export const OQIM_MOODS = ['energetic', 'happy', 'calm', 'sad', 'romantic'] as const;
export type OqimMood = (typeof OQIM_MOODS)[number];
/** Til guruhlari (bir nechtasi). `instrumental` — so'zsiz. */
export const OQIM_LANGUAGES = ['uz', 'ru', 'foreign', 'instrumental'] as const;
export type OqimLanguage = (typeof OQIM_LANGUAGES)[number];
/** Filtr guruhlari (bo'shatish tartibi shu nomlar bilan). */
export const OQIM_FILTER_GROUPS = ['activity', 'mood', 'language', 'familiarity'] as const;
export type OqimFilterGroup = (typeof OQIM_FILTER_GROUPS)[number];
/** Fikr-mulohaza turlari. */
export const OQIM_FEEDBACK_KINDS = [
  'like',
  'dislike',
  'skip',
  'complete',
  'less_like_this',
] as const;
export type OqimFeedbackKind = (typeof OQIM_FEEDBACK_KINDS)[number];
/** Nomzod manbalari (xarakter bo'yicha ulushlar shu nomlar bilan). */
export const OQIM_SOURCES = [
  'known',
  'top_artists',
  'similar',
  'neighbours',
  'new_releases',
  'popular',
  'explore',
] as const;
export type OqimSource = (typeof OQIM_SOURCES)[number];

/**
 * Kirish rejimi (`oqim_access` sozlamasi, admin): `premium` — faqat Premium boshlaydi (standart); `tuning_premium` —
 * bepul foydalanuvchi standart oqimni (reklama + skip limiti bilan) tinglaydi, sozlash va "yoqmadi"/"kamroq" —
 * Premium; `all` — hamma. `all_free_mode` (hamma bepul) yoqilsa — amalda `all` (Premium hammaga).
 */
export const OQIM_ACCESS_MODES = ['premium', 'tuning_premium', 'all'] as const;
export type OqimAccessMode = (typeof OQIM_ACCESS_MODES)[number];
export interface OqimCapabilities {
  oqimCanPlay: boolean;
  oqimCanTune: boolean;
}
/** `premium` — Premium (yoki hamma bepul rejimi) huquqi bor-yo'qligi. */
export function oqimCapabilities(mode: OqimAccessMode, premium: boolean): OqimCapabilities {
  if (premium || mode === 'all') return { oqimCanPlay: true, oqimCanTune: true };
  if (mode === 'tuning_premium') return { oqimCanPlay: true, oqimCanTune: false };
  return { oqimCanPlay: false, oqimCanTune: false };
}

export const oqimSettingsSchema = z
  .object({
    activity: z.enum(OQIM_ACTIVITIES).nullable().default(null),
    familiarity: z.enum(OQIM_FAMILIARITY).default('mixed'),
    moods: z.array(z.enum(OQIM_MOODS)).max(OQIM_MOODS.length).default([]),
    languages: z.array(z.enum(OQIM_LANGUAGES)).max(OQIM_LANGUAGES.length).default([]),
  })
  .strict()
  .transform((s) => ({ ...s, moods: [...new Set(s.moods)], languages: [...new Set(s.languages)] }));
export type OqimSettings = z.output<typeof oqimSettingsSchema>;
export type OqimSettingsInput = z.input<typeof oqimSettingsSchema>;
export const OQIM_DEFAULT_SETTINGS: OqimSettings = {
  activity: null,
  familiarity: 'mixed',
  moods: [],
  languages: [],
};
/** Sozlama standartdan farq qiladimi (bepul foydalanuvchi `tuning_premium` rejimida faqat standartni boshlaydi). */
export function isDefaultOqimSettings(s: OqimSettings): boolean {
  return (
    s.activity === null &&
    s.familiarity === 'mixed' &&
    s.moods.length === 0 &&
    s.languages.length === 0
  );
}

// ---------------------------------------------------------------- "To'lqin": yagona funksiya, bir nechta kirish nuqtasi
/**
 * "To'lqin" urug'i: trek ("Shu trekdan to'lqin"), artist ("Artistdan to'lqin") yoki albom ("Albomdan to'lqin").
 * Bitta funksiya — huquqqa qarab oqim (`POST /oqim/start`) yoki bepul radio dvigateli (`POST /radio`) ishlaydi
 * (`waveRoute`). Radio `RADIO_SEED_TYPES` bilan bir xil qiymatlar.
 */
export const WAVE_SEED_TYPES = ['track', 'artist', 'album'] as const;
export type WaveSeedType = (typeof WAVE_SEED_TYPES)[number];
export const waveSeedSchema = z.object({
  type: z.enum(WAVE_SEED_TYPES),
  id: uuid,
  title: z.string(),
});
export type WaveSeed = z.infer<typeof waveSeedSchema>;

/**
 * To'lqin qaysi dvigatelda ishlaydi — klientlardagi yagona marshrutlash funksiyasi:
 * - mehmon → `login`;
 * - `oqimCanPlay` (Premium, `tuning_premium` yoki `all` rejimi, `all_free_mode`) → `oqim` (urug' bilan);
 * - aks holda (`premium` rejimi, bepul foydalanuvchi) → `radio`: bepul radio dvigateli, o'sha urug' va nom bilan,
 *   yonida kichik "Premium bilan to'lqin sizni o'rganadi" taklifi.
 * Sozlash (`oqimCanTune`) yo'q bo'lsa oqim standart sozlama bilan boshlanadi (`waveSettings`).
 */
export type WaveRoute = 'login' | 'oqim' | 'radio';
export function waveRoute(i: { authed: boolean; canPlay: boolean }): WaveRoute {
  if (!i.authed) return 'login';
  return i.canPlay ? 'oqim' : 'radio';
}
/** Oqim sozlamasi: sozlash huquqi bo'lsa — foydalanuvchiniki, aks holda standart (sozlash Premium bilan). */
export function waveSettings(canTune: boolean, settings: OqimSettings): OqimSettings {
  return canTune ? settings : OQIM_DEFAULT_SETTINGS;
}

// ---------------------------------------------------------------- endpointlar
export const oqimStartSchema = z
  .object({
    // Zod 4: `.default()` qiymati sxemadan o'tmaydi — ichki defaultlar to'ldirilishi uchun `.prefault()`.
    settings: oqimSettingsSchema.prefault({}),
    /** Birinchi to'plam hajmi; bo'lmasa `oqim_config.startBatchSize`. */
    limit: z.number().int().min(1).max(20).optional(),
    /**
     * "Shu trekdan to'lqin": oqim shu trek atrofida boshlanadi — artist/janr/kayfiyat/tempo-energiya og'irliklari
     * (`oqim_config.seed`) sessiya boshida qo'yiladi, trekning qo'shnilari va o'xshash artistlari nomzodlarga qo'shiladi.
     * Urug' trek to'plamga kirmaydi (klient uni joriy trek sifatida davom ettiradi).
     */
    seedTrackId: uuid.optional(),
    /** "Artistdan to'lqin": artistning mashhur treklari + o'xshash artistlar (artist og'irligi `oqim_config.seed.artist`). */
    seedArtistId: uuid.optional(),
    /** "Albomdan to'lqin": albom treklarining ijrochilari, janri va kayfiyatlari (o'rtacha urug' og'irliklari). */
    seedAlbumId: uuid.optional(),
  })
  .refine((v) => [v.seedTrackId, v.seedArtistId, v.seedAlbumId].filter(Boolean).length <= 1, {
    message: "Faqat bitta urug' (seedTrackId | seedArtistId | seedAlbumId)",
    path: ['seedTrackId'],
  });
export type OqimStart = z.input<typeof oqimStartSchema>;
export const oqimNextQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).optional(),
});

export const oqimBatchSchema = z.object({
  sessionId: z.string(),
  settings: oqimSettingsSchema,
  tracks: z.array(trackSummarySchema),
  /** Mos trek yetmagani uchun bo'shatilgan filtr guruhlari (UI "filtrlar yumshatildi" xabarini ko'rsatadi). */
  relaxed: z.array(z.enum(OQIM_FILTER_GROUPS)),
  /** Sessiya urug' trekdan boshlangan bo'lsa — uning ID'si (eski serverlar yubormaydi). */
  seedTrackId: uuid.nullable().optional(),
  /** Urug' (trek/artist/albom) va nomi — manba "To'lqin: {nom}" (eski serverlar yubormaydi). */
  seed: waveSeedSchema.nullable().optional(),
});
export type OqimBatch = z.infer<typeof oqimBatchSchema>;

export const oqimFeedbackSchema = z.object({
  trackId: uuid,
  kind: z.enum(OQIM_FEEDBACK_KINDS),
  /** Trekning qaysi joyida (ms) — skip uchun "erta skip" chegarasi shu bo'yicha. */
  positionMs: z
    .number()
    .int()
    .min(0)
    .max(24 * 3600_000)
    .default(0),
});
export type OqimFeedback = z.input<typeof oqimFeedbackSchema>;
export const oqimFeedbackResultSchema = z.object({
  accepted: z.literal(true),
  /** Trek sessiyadan (va dislike bo'lsa — doimiy) chiqarildi. */
  excluded: z.boolean(),
  /** Skip erta deb baholandimi (`earlySkipSec` dan oldin). */
  earlySkip: z.boolean(),
});
export type OqimFeedbackResult = z.infer<typeof oqimFeedbackResultSchema>;

export const oqimPreferencesSchema = z.object({
  settings: oqimSettingsSchema,
  updatedAt: z.string().nullable(),
});
export type OqimPreferences = z.infer<typeof oqimPreferencesSchema>;

export const dislikedTrackSchema = z.object({ track: trackSummarySchema, createdAt: z.string() });
export type DislikedTrack = z.infer<typeof dislikedTrackSchema>;
export const dislikesPageSchema = z.object({
  items: z.array(dislikedTrackSchema),
  nextCursor: z.string().nullable(),
});
export type DislikesPage = z.infer<typeof dislikesPageSchema>;
export const dislikesQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Admin/studio: trek kayfiyat va faoliyat teglari. */
export const trackOqimTagsSchema = z.object({
  moodIds: z.array(uuid).max(5),
  activities: z.array(z.enum(OQIM_ACTIVITIES)).max(OQIM_ACTIVITIES.length),
});
export type TrackOqimTags = z.infer<typeof trackOqimTagsSchema>;
export const trackOqimTagsViewSchema = trackOqimTagsSchema.extend({
  features: z
    .object({
      tempoBpm: z.number().nullable(),
      energy: z.number().nullable(),
      loudnessLufs: z.number().nullable(),
      dynamicRangeDb: z.number().nullable(),
      speechHint: z.number().nullable(),
      instrumentalHint: z.number().nullable(),
      computedAt: z.string(),
    })
    .nullable(),
});
export type TrackOqimTagsView = z.infer<typeof trackOqimTagsViewSchema>;
export const audioFeaturesBackfillSchema = z.object({
  force: z.boolean().default(false),
  limit: z.number().int().min(1).max(5000).optional(),
});
export const audioFeaturesBackfillResultSchema = z.object({
  enqueued: z.literal(true),
  jobId: z.string().nullable(),
});
export type AudioFeaturesBackfillResult = z.infer<typeof audioFeaturesBackfillResultSchema>;

export const OQIM_ENDPOINTS = {
  start: '/oqim/start',
  next: (sessionId: string, limit?: number) =>
    `/oqim/${e(sessionId)}/next${limit ? `?limit=${limit}` : ''}`,
  feedback: (sessionId: string) => `/oqim/${e(sessionId)}/feedback`,
  preferences: '/oqim/preferences',
  dislikes: (cursor?: string | null) => `/me/dislikes${cursor ? `?cursor=${e(cursor)}` : ''}`,
  dislike: (trackId: string) => `/me/dislikes/${e(trackId)}`,
  adminTrackTags: (trackId: string) => `/admin/oqim/tracks/${e(trackId)}/tags`,
  adminBackfill: '/admin/oqim/audio-features/backfill',
} as const;

// ---------------------------------------------------------------- sozlanadigan qiymatlar (`oqim_config`)
const unit = z.number().min(0).max(1);
const range = (min: number, max: number) =>
  z
    .tuple([z.number().min(min).max(max), z.number().min(min).max(max)])
    .refine(([a, b]) => a <= b, { message: 'min <= max' });
/** Xususiyat oraliqlari (bo'lmasa — shu o'lcham bo'yicha cheklov yo'q) va mos Mood slug'lari. */
const profileSchema = z.object({
  tempo: range(30, 260).nullable(),
  energy: range(0, 1).nullable(),
  /** `moods.slug` (tahririy/artist teglari). */
  moodSlugs: z.array(z.string().min(1).max(80)).max(30),
});
export type OqimProfile = z.infer<typeof profileSchema>;
const sourceMix = z.object(
  Object.fromEntries(OQIM_SOURCES.map((s) => [s, unit])) as Record<OqimSource, typeof unit>,
);

export const oqimConfigSchema = z.object({
  /** Birinchi to'plam (start) va keyingi to'plamlar hajmi. */
  startBatchSize: z.number().int().min(3).max(20),
  batchSize: z.number().int().min(5).max(10),
  /** Sessiya Redis'da necha soat yashaydi (oxirgi murojaatdan). */
  sessionTtlHours: z.number().int().min(1).max(48),
  /** Bitta to'plamda bitta artistdan ko'pi bilan. */
  maxPerArtistPerBatch: z.number().int().min(1).max(5),
  /** Shundan oldin skip — "erta skip" (kuchli salbiy signal), soniya. */
  earlySkipSec: z.number().int().min(5).max(120),
  /** Fikr-mulohaza og'irliklari (artist/janr/kayfiyat/xususiyat-bucket bo'yicha qo'shiladi). */
  feedback: z.object({
    like: z.object({
      artist: z.number().min(-5).max(5),
      genre: z.number().min(-5).max(5),
      mood: z.number().min(-5).max(5),
      bucket: z.number().min(-5).max(5),
    }),
    complete: z.object({
      artist: z.number().min(-5).max(5),
      genre: z.number().min(-5).max(5),
      mood: z.number().min(-5).max(5),
      bucket: z.number().min(-5).max(5),
    }),
    skip: z.object({
      artist: z.number().min(-5).max(5),
      genre: z.number().min(-5).max(5),
      mood: z.number().min(-5).max(5),
      bucket: z.number().min(-5).max(5),
    }),
    earlySkip: z.object({
      artist: z.number().min(-5).max(5),
      genre: z.number().min(-5).max(5),
      mood: z.number().min(-5).max(5),
      bucket: z.number().min(-5).max(5),
    }),
    dislike: z.object({
      artist: z.number().min(-5).max(5),
      genre: z.number().min(-5).max(5),
      mood: z.number().min(-5).max(5),
      bucket: z.number().min(-5).max(5),
    }),
    lessLikeThis: z.object({
      artist: z.number().min(-5).max(5),
      genre: z.number().min(-5).max(5),
      mood: z.number().min(-5).max(5),
      bucket: z.number().min(-5).max(5),
    }),
  }),
  /**
   * "Shu trekdan to'lqin": urug' trekdan sessiya boshidagi og'irliklar (artist/janr/kayfiyat/xususiyat-bucket).
   * Eski saqlangan sozlamalarda yo'q — standart qiymat bilan to'ldiriladi.
   */
  seed: z
    .object({
      artist: z.number().min(-5).max(5),
      genre: z.number().min(-5).max(5),
      mood: z.number().min(-5).max(5),
      bucket: z.number().min(-5).max(5),
    })
    .default({ artist: 2, genre: 0.8, mood: 0.6, bucket: 0.6 }),
  /** Yangi signal qo'shilganda eski og'irliklar shu koeffitsient bilan so'nadi (1 — so'nmaydi). */
  weightDecay: z.number().min(0.5).max(1),
  /** Moslashuv og'irliklarining umumiy ballga ta'siri. */
  adaptationStrength: z.number().min(0).max(5),
  /** Xususiyati/tegi noma'lum trek uchun jarima (filtr bor bo'lganda). */
  unknownPenalty: z.number().min(0).max(5),
  /** Har bir nomzodga tasodifiy qo'shimcha (xilma-xillik) — 0..N. */
  jitter: z.number().min(0).max(2),
  /** Xarakter → nomzod manbalari ulushi va "eshitilgan"ni chiqarish (kun; 0 — chiqarilmaydi). */
  familiarity: z.object(
    Object.fromEntries(
      OQIM_FAMILIARITY.map((f) => [
        f,
        z.object({ sources: sourceMix, excludeHeardDays: z.number().int().min(0).max(365) }),
      ]),
    ) as Record<
      OqimFamiliarity,
      z.ZodObject<{ sources: typeof sourceMix; excludeHeardDays: z.ZodNumber }>
    >,
  ),
  /** Har manbadan olinadigan nomzodlar soni. */
  poolPerSource: z.number().int().min(10).max(500),
  activities: z.object(
    Object.fromEntries(OQIM_ACTIVITIES.map((a) => [a, profileSchema])) as Record<
      OqimActivity,
      typeof profileSchema
    >,
  ),
  moods: z.object(
    Object.fromEntries(OQIM_MOODS.map((m) => [m, profileSchema])) as Record<
      OqimMood,
      typeof profileSchema
    >,
  ),
  /** Til guruhlari: ISO 639-1 kodlari; instrumental — kod(lar) yoki audio tahlil belgisi. */
  languages: z.object({
    uz: z.array(z.string().min(2).max(8)).min(1).max(10),
    ru: z.array(z.string().min(2).max(8)).min(1).max(10),
    instrumentalCodes: z.array(z.string().min(2).max(8)).max(10),
    instrumentalHintMin: unit,
  }),
  /** To'plam shundan kam chiqsa filtrlar shu tartibda bo'shatiladi. */
  relaxOrder: z.array(z.enum(OQIM_FILTER_GROUPS)).max(OQIM_FILTER_GROUPS.length),
  minMatches: z.number().int().min(1).max(20),
});
export type OqimConfig = z.infer<typeof oqimConfigSchema>;

const fb = (artist: number, genre: number, mood: number, bucket: number) => ({
  artist,
  genre,
  mood,
  bucket,
});
const mix = (
  known: number,
  top_artists: number,
  similar: number,
  neighbours: number,
  new_releases: number,
  popular: number,
  explore: number,
) => ({
  known,
  top_artists,
  similar,
  neighbours,
  new_releases,
  popular,
  explore,
});
export const OQIM_CONFIG_DEFAULT: OqimConfig = {
  startBatchSize: 10,
  batchSize: 8,
  sessionTtlHours: 6,
  maxPerArtistPerBatch: 2,
  earlySkipSec: 30,
  feedback: {
    like: fb(1.2, 0.5, 0.4, 0.3),
    complete: fb(0.3, 0.15, 0.1, 0.1),
    skip: fb(-0.3, -0.1, -0.1, -0.1),
    earlySkip: fb(-1, -0.35, -0.3, -0.3),
    dislike: fb(-2.5, -0.6, -0.4, -0.3),
    lessLikeThis: fb(-1.5, -0.8, -0.6, -0.6),
  },
  seed: fb(2, 0.8, 0.6, 0.6),
  weightDecay: 0.92,
  adaptationStrength: 1,
  unknownPenalty: 0.4,
  jitter: 0.15,
  familiarity: {
    familiar: { sources: mix(0.5, 0.3, 0.05, 0.1, 0.05, 0, 0), excludeHeardDays: 0 },
    mixed: { sources: mix(0.2, 0.2, 0.15, 0.2, 0.1, 0.1, 0.05), excludeHeardDays: 0 },
    discover: { sources: mix(0, 0.05, 0.3, 0.25, 0.1, 0.1, 0.2), excludeHeardDays: 90 },
    popular: { sources: mix(0.05, 0.1, 0.05, 0.1, 0.1, 0.6, 0), excludeHeardDays: 0 },
  },
  poolPerSource: 120,
  activities: {
    wake_up: { tempo: [85, 130], energy: [0.35, 0.8], moodSlugs: ['ertalabki', 'morning'] },
    commute: { tempo: [90, 140], energy: [0.4, 0.9], moodSlugs: ['tungi-sayr', 'yolda', 'drive'] },
    focus: { tempo: [60, 120], energy: [0.1, 0.55], moodSlugs: ['meditatsiya', 'focus'] },
    workout: { tempo: [115, 190], energy: [0.65, 1], moodSlugs: ['sport', 'workout'] },
    relax: { tempo: [55, 110], energy: [0, 0.5], moodSlugs: ['meditatsiya', 'chill', 'sokin'] },
    sleep: { tempo: [40, 95], energy: [0, 0.3], moodSlugs: ['meditatsiya', 'sleep'] },
    celebration: { tempo: [100, 180], energy: [0.6, 1], moodSlugs: ['bayram', 'toy', 'party'] },
  },
  moods: {
    energetic: { tempo: [115, 200], energy: [0.65, 1], moodSlugs: ['sport', 'energik', 'energy'] },
    happy: {
      tempo: [95, 160],
      energy: [0.5, 1],
      moodSlugs: ['bayram', 'ertalabki', 'quvnoq', 'happy'],
    },
    calm: {
      tempo: [50, 110],
      energy: [0, 0.45],
      moodSlugs: ['meditatsiya', 'tungi-sayr', 'sokin', 'chill'],
    },
    sad: { tempo: [50, 105], energy: [0, 0.5], moodSlugs: ['gamgin', 'sad'] },
    romantic: { tempo: [60, 120], energy: [0.15, 0.65], moodSlugs: ['romantik', 'romantic'] },
  },
  languages: { uz: ['uz'], ru: ['ru'], instrumentalCodes: ['zxx'], instrumentalHintMin: 0.7 },
  relaxOrder: ['mood', 'activity', 'language', 'familiarity'],
  minMatches: 3,
};

/** Audio tahlil (worker) sozlamalari — `audio_features_config`. */
export const audioFeaturesConfigSchema = z.object({
  /** Tahlil qilinadigan bo'lak (soniya) — trek o'rtasidan. */
  analyzeSeconds: z.number().int().min(20).max(300),
  /** BPM `tracks.bpm` ga yoziladi, agar bo'sh bo'lsa va ishonch shundan yuqori. */
  bpmConfidenceMin: z.number().min(0).max(1),
  /** Backfill vazifasi bir martada nechta trekni navbatga qo'yadi. */
  backfillBatch: z.number().int().min(10).max(2000),
});
export type AudioFeaturesConfig = z.infer<typeof audioFeaturesConfigSchema>;
export const AUDIO_FEATURES_CONFIG_DEFAULT: AudioFeaturesConfig = {
  analyzeSeconds: 90,
  bpmConfidenceMin: 0.3,
  backfillBatch: 200,
};
