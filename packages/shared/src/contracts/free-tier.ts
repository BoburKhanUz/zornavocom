/**
 * Bepul va Premium farqi (docs/SPEC.md "Bepul va Premium farqi") — web (`/premium`) va mobil (Premium ekrani)
 * taqqoslash jadvali, upsell oynasi va bepul tarif cheklovlari shu yerdan quriladi. Hamma qiymat sozlamalardan
 * (`GET /settings/public`) olinadi: admin panelda o'zgartirilsa ikkala klientda ham o'zgaradi, kodda raqam yo'q.
 *
 * Amaldagi huquq (foydalanuvchi bepulmi, sinovdami) — `GET /player/entitlements` / `GET /billing/me`
 * (`shuffleOnly`, `skipLimitPerHour`, `trialEndsAt`); `all_free_mode` yoqilganda server hammaga Premium beradi.
 */
import type { AudioQuality } from '../enums';
import { qualityKbps } from './audio-quality';
import type { ClientPublicSettings } from './listener-parity';

// =====================================================================
// Taqqoslash jadvali
// =====================================================================

/** Jadval qatorlari (tartib — ko'rsatish tartibi). i18n: `premium.compare.rows.<row>`. */
export const PLAN_COMPARISON_ROWS = [
  'ads',
  'pickTrack',
  'skips',
  'quality',
  'offline',
  'repeatOne',
  'oqimTuning',
  'earlyAccess',
] as const;
export type PlanComparisonRow = (typeof PLAN_COMPARISON_ROWS)[number];

/** Katak qiymati. i18n: `premium.compare.cell.<kind>` (`count`/`kbps` parametrlari bilan). */
export type PlanCell =
  | { kind: 'yes' }
  | { kind: 'no' }
  | { kind: 'unlimited' }
  | { kind: 'perHour'; count: number }
  | { kind: 'kbps'; kbps: number }
  | { kind: 'lossless' }
  | { kind: 'shuffleOnly' }
  | { kind: 'basic' }
  | { kind: 'withAds' }
  | { kind: 'noAds' };

export interface PlanComparisonLine {
  row: PlanComparisonRow;
  free: PlanCell;
  premium: PlanCell;
}

type ComparisonSettings = Pick<
  ClientPublicSettings,
  | 'ads_enabled'
  | 'free_skip_limit_per_hour'
  | 'free_shuffle_only'
  | 'free_max_quality'
  | 'premium_max_quality'
  | 'offline_requires_premium'
  | 'oqim_access'
>;

const qualityCell = (q: AudioQuality): PlanCell => {
  const kbps = qualityKbps(q);
  return kbps === null ? { kind: 'lossless' } : { kind: 'kbps', kbps };
};

/**
 * Bepul va Premium taqqoslash jadvali (sozlamalardan). `all_free_mode` jadvalga ta'sir qilmaydi — u Premium
 * yoqilgandan keyingi farqni ko'rsatadi; "hamma bepul" banneri alohida.
 */
export function buildPlanComparison(s: ComparisonSettings): PlanComparisonLine[] {
  const yes: PlanCell = { kind: 'yes' };
  const no: PlanCell = { kind: 'no' };
  const skip = s.free_skip_limit_per_hour;
  return [
    {
      row: 'ads',
      free: s.ads_enabled ? { kind: 'withAds' } : { kind: 'noAds' },
      premium: { kind: 'noAds' },
    },
    { row: 'pickTrack', free: s.free_shuffle_only ? { kind: 'shuffleOnly' } : yes, premium: yes },
    {
      row: 'skips',
      free: skip > 0 ? { kind: 'perHour', count: skip } : { kind: 'unlimited' },
      premium: { kind: 'unlimited' },
    },
    {
      row: 'quality',
      free: qualityCell(s.free_max_quality),
      premium: qualityCell(s.premium_max_quality),
    },
    { row: 'offline', free: s.offline_requires_premium ? no : yes, premium: yes },
    { row: 'repeatOne', free: s.free_shuffle_only ? no : yes, premium: yes },
    {
      row: 'oqimTuning',
      free:
        s.oqim_access === 'all' ? yes : s.oqim_access === 'tuning_premium' ? { kind: 'basic' } : no,
      premium: yes,
    },
    { row: 'earlyAccess', free: no, premium: yes },
  ];
}

/** Hamma uchun bepul imkoniyatlar (i18n: `premium.compare.freeForAll.<key>`). */
export const FREE_FOR_ALL_FEATURES = [
  'lyrics',
  'playlists',
  'recommendations',
  'radio',
  'sleepTimer',
  'wrapped',
] as const;
export type FreeForAllFeature = (typeof FREE_FOR_ALL_FEATURES)[number];

// =====================================================================
// Upsell (PremiumGate) — bitta komponent, sabab bo'yicha sarlavha
// =====================================================================

/** Upsell oynasi sababi (i18n: `premium.upsell.reasons.<reason>.title|text`). */
export const PREMIUM_UPSELL_REASONS = [
  'shuffle',
  'repeat',
  'skip',
  'offline',
  'quality',
  'oqim',
  'earlyAccess',
  'generic',
] as const;
export type PremiumUpsellReason = (typeof PREMIUM_UPSELL_REASONS)[number];

/** Upsell oynasidagi afzalliklar ro'yxati (i18n: `premium.upsell.benefits.<key>`). */
export const PREMIUM_UPSELL_BENEFITS = [
  'pickTrack',
  'skips',
  'adFree',
  'quality',
  'offline',
  'oqim',
  'earlyAccess',
] as const;
export type PremiumUpsellBenefit = (typeof PREMIUM_UPSELL_BENEFITS)[number];

// =====================================================================
// Bepul tarif: faqat aralash ijro (free_shuffle_only)
// =====================================================================

/** Bepul foydalanuvchi trekni tanlay olmaydigan to'plamlar. Qidiruv, bitta trek sahifasi, artist, chart — cheklanmaydi. */
export const SHUFFLE_ONLY_CONTEXTS = ['album', 'playlist', 'liked'] as const;
export type ShuffleOnlyContext = (typeof SHUFFLE_ONLY_CONTEXTS)[number];

export const isShuffleOnlyContext = (ctx: string | null | undefined): ctx is ShuffleOnlyContext =>
  (SHUFFLE_ONLY_CONTEXTS as readonly string[]).includes(ctx ?? '');

/** Ijro manbasi (`PlaySource`) va kontekst id bo'yicha cheklanadigan to'plam turi: albom, pleylist, "Yoqqanlar" (`library` + `liked`). */
export function shuffleContextOf(
  source: string | null | undefined,
  contextId: string | null | undefined,
): ShuffleOnlyContext | null {
  if (source === 'album') return 'album';
  if (source === 'playlist') return 'playlist';
  if (source === 'library' && contextId === 'liked') return 'liked';
  return null;
}

export interface CollectionPlayIntent {
  /** Navbat shu indeksdan boshlanadi (shuffle yoqilganda — tasodifiy indeks). */
  startIndex: number;
  /** Navbat aralash (shuffle) rejimida boshlansinmi. */
  shuffle: boolean;
  /** Foydalanuvchi tanlovi cheklandi — "Premium bilan istalgan trekni tanlang" ishorasi ko'rsatilsin. */
  restricted: boolean;
}

/**
 * To'plamdagi trek bosilganda nima ijro etilishi. `shuffleOnly` (entitlement) va to'plam turi bo'yicha:
 * cheklangan bo'lsa — to'plam aralash rejimda tasodifiy trekdan boshlanadi; aks holda — tanlangan trek.
 * `random` — testlar uchun (standart `Math.random`).
 */
export function collectionPlayIntent(
  opts: {
    shuffleOnly: boolean;
    context: string | null | undefined;
    index: number;
    total: number;
    shuffle?: boolean;
  },
  random: () => number = Math.random,
): CollectionPlayIntent {
  const total = Math.max(0, opts.total);
  const index = Math.min(Math.max(0, opts.index), Math.max(0, total - 1));
  if (opts.shuffleOnly && isShuffleOnlyContext(opts.context) && total > 0) {
    return {
      startIndex: Math.min(total - 1, Math.floor(random() * total)),
      shuffle: true,
      restricted: true,
    };
  }
  return { startIndex: index, shuffle: Boolean(opts.shuffle), restricted: false };
}

/** Takrorlash rejimlari aylanmasi: bepul tarifda (`shuffleOnly`) "bittasini takrorlash" o'tkazib yuboriladi. */
export function nextRepeatMode(
  current: 'off' | 'all' | 'one',
  shuffleOnly: boolean,
): 'off' | 'all' | 'one' {
  if (current === 'off') return 'all';
  if (current === 'all') return shuffleOnly ? 'off' : 'one';
  return 'off';
}

// =====================================================================
// Xush kelibsiz sinov
// =====================================================================

/** Sinov tugashiga necha kun qoldi (yuqoriga yaxlitlangan; tugagan yoki yo'q — 0). */
export function trialDaysLeft(endsAt: string | null | undefined, now: number = Date.now()): number {
  if (!endsAt) return 0;
  const ms = Date.parse(endsAt) - now;
  return Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / 86_400_000) : 0;
}

/** Skip limiti: keyingi skipgacha qolgan vaqt "m:ss" ko'rinishida (sheet'dagi teskari sanoq). */
export function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
