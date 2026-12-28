/**
 * Royalti hisobining sof (DB'siz) yadrosi — pro-rata, Spotify modeli. Qoidalar: docs/DB.md §3.
 *
 *   N  = Σ(gross − fees − taxes)                         (UZS, minor birlik)
 *   P  = N − ⌊N × platform_share_bps / 10000⌋            (hovuz)
 *   T  = Σ_t (counted_t + held_t)                         (maxraj; excluded kirmaydi)
 *   A_t: P ni treklar orasida (counted_t + held_t) og'irligi bilan **eng katta qoldiq** usulida taqsimlash
 *   Trek ichida: A_t ni segmentlar (split × hold) orasida plays × share_bps og'irligi bilan, yana eng katta qoldiq
 *   Alohida ulushli ega (artist/leybl kelishuvi): summasi N dan o'z ulushi ayirilib hisoblanadi. Farq faqat platforma
 *   ulushidan chiqadi/unga qo'shiladi — boshqa egalarning summasi bir tiyin ham o'zgarmaydi.
 *   Hold oynasidagi segment summasi — heldAmount (escrow), qolgani — amount (to'lanadigan).
 *
 * DB.md'dagi `⌊…⌋` + "qoldiq run'da" o'rniga eng katta qoldiq usuli ishlatiladi: Σ = P aniq (T > 0 bo'lsa
 * qoldiq 0), natija deterministik (teng qoldiqlarda kalit bo'yicha tartib). T = 0 bo'lsa butun hovuz qoldiqda.
 * Barcha hisob BigInt'da; Map/ro'yxat tartibi natijaga ta'sir qilmaydi (kalitlar bo'yicha saralanadi).
 */
import { createHash } from 'node:crypto';

/** Firibgarlik istisno qoidalari versiyasi (SQL'dagi qoidalar o'zgarsa oshiriladi; config snapshot'ga yoziladi). */
export const FRAUD_RULES_VERSION = '2026-12-23.1';

export type HolderType = 'artist' | 'label';

/** Standartdan boshqacha kelishilgan platforma ulushi. */
export interface HolderShare {
  holderType: HolderType;
  holderId: string;
  shareBps: number;
}

export interface RoyaltyConfigSnapshot {
  platformShareBps: number;
  /** Shu oyda amal qilgan alohida ulushlar (yo'q bo'lsa — maydon yozilmaydi). */
  holderShares?: HolderShare[];
  minPlaySeconds: number;
  fraudRulesVersion: string;
  splitSource: 'track_rights_splits';
  rounding: 'largest_remainder';
  /** Shu vaqtdan keyin kelgan hodisalar run'ga kirmaydi (qayta ishga tushirish uchun barqaror chegara). */
  cutoffAt: string;
}

export interface RevenueLine {
  id: string;
  source: string;
  grossMinor: bigint;
  feesMinor: bigint;
  taxesMinor: bigint;
}

/** Trek bo'yicha tinglashlar (split'siz): counted — hold'siz, held — hold oynasida, excluded — maxrajda yo'q. */
export interface TrackPlayTotals {
  trackId: string;
  counted: bigint;
  held: bigint;
  excluded: bigint;
  premium: bigint;
}

/**
 * Hisoblanadigan tinglashlar segmenti: (trek, split yoki snapshot egasi, hold). `splitId = null` — ijro paytida
 * split yo'q, `play_events` dagi huquq egasi snapshot'i (100%). `holdId` — hold oynasidagi tinglashlar.
 */
export interface PlaySegment {
  trackId: string;
  splitId: string | null;
  holderType: HolderType;
  holderId: string;
  shareBps: number;
  holdId: string | null;
  plays: bigint;
  premium: bigint;
}

export interface StatementLineResult {
  trackId: string;
  splitId: string | null;
  shareBps: number;
  countedPlays: bigint;
  heldPlays: bigint;
  premiumPlays: bigint;
  amountMinor: bigint;
  heldAmountMinor: bigint;
}

export interface StatementResult {
  holderType: HolderType;
  holderId: string;
  countedPlays: bigint;
  heldPlays: bigint;
  sharePpm: number;
  /** Shu egaga qo'llangan platforma ulushi. */
  platformShareBps: number;
  amountMinor: bigint;
  heldAmountMinor: bigint;
  /** holdId → escrow summasi (ledger `royalty_hold` yozuvlari shu bo'yicha). */
  holdAmounts: Map<string, bigint>;
  lines: StatementLineResult[];
}

export interface TrackResult extends TrackPlayTotals {
  amountMinor: bigint;
}

export interface RoyaltyResult {
  netRevenueMinor: bigint;
  platformShareMinor: bigint;
  poolMinor: bigint;
  totalCountedPlays: bigint;
  totalHeldPlays: bigint;
  roundingRemainderMinor: bigint;
  tracks: TrackResult[];
  statements: StatementResult[];
}

export class RoyaltyCalcError extends Error {
  constructor(
    public readonly code:
      'NEGATIVE_REVENUE' | 'SPLIT_COVERAGE' | 'INVALID_SHARE' | 'INVALID_CONFIG',
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Eng katta qoldiq (Hamilton) usuli: `total` ni og'irliklar bo'yicha butun sonlarga bo'ladi, Σ = total.
 * Og'irliklar yig'indisi 0 bo'lsa hammasi 0 (chaqiruvchi qoldiqni o'zi hisobga oladi).
 * Teng qoldiqlarda kalit (satr) bo'yicha o'sish tartibida — natija kirish tartibiga bog'liq emas.
 */
export function largestRemainder(
  total: bigint,
  weights: Array<{ key: string; weight: bigint }>,
): Map<string, bigint> {
  const out = new Map<string, bigint>();
  if (total < 0n) throw new RangeError("total manfiy bo'lishi mumkin emas");
  const sumW = weights.reduce((a, w) => {
    if (w.weight < 0n) throw new RangeError("og'irlik manfiy");
    return a + w.weight;
  }, 0n);
  if (sumW === 0n) {
    for (const w of weights) out.set(w.key, 0n);
    return out;
  }
  const rows = weights.map((w) => {
    const num = total * w.weight;
    return { key: w.key, base: num / sumW, rem: num % sumW };
  });
  let left = total - rows.reduce((a, r) => a + r.base, 0n);
  rows.sort((a, b) => (a.rem === b.rem ? cmp(a.key, b.key) : a.rem > b.rem ? -1 : 1));
  for (const r of rows) {
    out.set(r.key, r.base + (left > 0n ? 1n : 0n));
    if (left > 0n) left -= 1n;
  }
  return out;
}

export function netRevenue(lines: RevenueLine[]): bigint {
  return lines.reduce((a, l) => a + l.grossMinor - l.feesMinor - l.taxesMinor, 0n);
}

export function poolFromNet(
  net: bigint,
  platformShareBps: number,
): { platformShare: bigint; pool: bigint } {
  if (!Number.isInteger(platformShareBps) || platformShareBps < 0 || platformShareBps > 10_000) {
    throw new RoyaltyCalcError('INVALID_CONFIG', "platform_share_bps 0..10000 bo'lishi kerak");
  }
  if (net < 0n)
    throw new RoyaltyCalcError(
      'NEGATIVE_REVENUE',
      'Sof daromad manfiy — tuzatish kiritilishi kerak',
      { net: net.toString() },
    );
  const platformShare = (net * BigInt(platformShareBps)) / 10_000n;
  return { platformShare, pool: net - platformShare };
}

const holderKey = (t: HolderType, id: string) => `${t}:${id}`;
const segKey = (s: PlaySegment) =>
  `${s.splitId ?? '-'}|${s.holderType}:${s.holderId}|${s.holdId ?? '-'}`;

/** Asosiy hisob. Kirish tartibi natijaga ta'sir qilmaydi. */
export function calculateRoyalties(input: {
  config: Pick<RoyaltyConfigSnapshot, 'platformShareBps' | 'holderShares'>;
  revenue: RevenueLine[];
  tracks: TrackPlayTotals[];
  segments: PlaySegment[];
}): RoyaltyResult {
  const net = netRevenue(input.revenue);
  const base = poolFromNet(net, input.config.platformShareBps);
  let { platformShare, pool } = base;
  const custom = new Map<string, number>();
  for (const h of input.config.holderShares ?? []) {
    if (!Number.isInteger(h.shareBps) || h.shareBps < 0 || h.shareBps > 10_000)
      throw new RoyaltyCalcError('INVALID_CONFIG', "Alohida ulush 0..10000 bo'lishi kerak", h);
    if (h.shareBps !== input.config.platformShareBps)
      custom.set(holderKey(h.holderType, h.holderId), h.shareBps);
  }

  const tracks = [...input.tracks].sort((a, b) => cmp(a.trackId, b.trackId));
  const segByTrack = new Map<string, PlaySegment[]>();
  for (const s of input.segments) {
    if (!Number.isInteger(s.shareBps) || s.shareBps < 1 || s.shareBps > 10_000) {
      throw new RoyaltyCalcError('INVALID_SHARE', `Noto'g'ri ulush: ${s.shareBps}`, {
        trackId: s.trackId,
        splitId: s.splitId,
      });
    }
    const list = segByTrack.get(s.trackId) ?? [];
    list.push(s);
    segByTrack.set(s.trackId, list);
  }

  // Har trekda segmentlar tinglashlarni to'liq (10000 bps) qoplashi shart — aks holda split xato.
  const coverageErrors: string[] = [];
  for (const t of tracks) {
    const segs = segByTrack.get(t.trackId) ?? [];
    const covered = segs.reduce((a, s) => a + s.plays * BigInt(s.shareBps), 0n);
    const heldCovered = segs
      .filter((s) => s.holdId)
      .reduce((a, s) => a + s.plays * BigInt(s.shareBps), 0n);
    if (covered !== (t.counted + t.held) * 10_000n || heldCovered !== t.held * 10_000n)
      coverageErrors.push(t.trackId);
  }
  for (const trackId of segByTrack.keys())
    if (!tracks.some((t) => t.trackId === trackId)) coverageErrors.push(trackId);
  if (coverageErrors.length) {
    throw new RoyaltyCalcError(
      'SPLIT_COVERAGE',
      "Ijro paytidagi ulushlar yig'indisi 10000 bps emas",
      { trackIds: [...new Set(coverageErrors)].sort() },
    );
  }

  const totalCounted = tracks.reduce((a, t) => a + t.counted, 0n);
  const totalHeld = tracks.reduce((a, t) => a + t.held, 0n);
  const trackWeights = tracks.map((t) => ({ key: t.trackId, weight: t.counted + t.held }));
  const trackAmounts = largestRemainder(pool, trackWeights);
  // Alohida ulush uchun: platforma ulushi ayirilmagan (N dan) taqsimot.
  const trackNets = custom.size ? largestRemainder(net, trackWeights) : null;

  const statements = new Map<string, StatementResult>();
  const lines = new Map<string, StatementLineResult>();
  const trackResults: TrackResult[] = [];
  let distributed = 0n;

  for (const t of tracks) {
    const a = trackAmounts.get(t.trackId) ?? 0n;
    const segs = (segByTrack.get(t.trackId) ?? [])
      .slice()
      .sort((x, y) => cmp(segKey(x), segKey(y)));
    const segWeights = segs.map((s) => ({ key: segKey(s), weight: s.plays * BigInt(s.shareBps) }));
    const segAmounts = largestRemainder(a, segWeights);
    if (trackNets && segs.some((s) => custom.has(holderKey(s.holderType, s.holderId)))) {
      const segNets = largestRemainder(trackNets.get(t.trackId) ?? 0n, segWeights);
      for (const s of segs) {
        const bps = custom.get(holderKey(s.holderType, s.holderId));
        if (bps === undefined) continue;
        const std = segAmounts.get(segKey(s)) ?? 0n;
        const gross = segNets.get(segKey(s)) ?? 0n;
        let delta = gross - (gross * BigInt(bps)) / 10_000n - std;
        // Yaxlitlash tufayli platforma ulushi manfiy bo'lib qolmasin.
        if (delta > platformShare) delta = platformShare;
        segAmounts.set(segKey(s), std + delta);
        platformShare -= delta;
        pool += delta;
      }
    }
    const trackAmount = [...segAmounts.values()].reduce((x, y) => x + y, 0n);
    trackResults.push({ ...t, amountMinor: trackAmount });
    distributed += trackAmount;
    for (const s of segs) {
      const amt = segAmounts.get(segKey(s)) ?? 0n;
      const hk = holderKey(s.holderType, s.holderId);
      let st = statements.get(hk);
      if (!st) {
        st = {
          holderType: s.holderType,
          holderId: s.holderId,
          countedPlays: 0n,
          heldPlays: 0n,
          sharePpm: 0,
          platformShareBps: custom.get(hk) ?? input.config.platformShareBps,
          amountMinor: 0n,
          heldAmountMinor: 0n,
          holdAmounts: new Map(),
          lines: [],
        };
        statements.set(hk, st);
      }
      const lk = `${hk}|${t.trackId}|${s.splitId ?? '-'}`;
      let line = lines.get(lk);
      if (!line) {
        line = {
          trackId: t.trackId,
          splitId: s.splitId,
          shareBps: s.shareBps,
          countedPlays: 0n,
          heldPlays: 0n,
          premiumPlays: 0n,
          amountMinor: 0n,
          heldAmountMinor: 0n,
        };
        lines.set(lk, line);
        st.lines.push(line);
      }
      line.premiumPlays += s.premium;
      if (s.holdId) {
        line.heldPlays += s.plays;
        line.heldAmountMinor += amt;
        st.heldPlays += s.plays;
        st.heldAmountMinor += amt;
        st.holdAmounts.set(s.holdId, (st.holdAmounts.get(s.holdId) ?? 0n) + amt);
      } else {
        line.countedPlays += s.plays;
        line.amountMinor += amt;
        st.countedPlays += s.plays;
        st.amountMinor += amt;
      }
    }
  }

  const statementList = [...statements.values()].sort((a, b) =>
    cmp(holderKey(a.holderType, a.holderId), holderKey(b.holderType, b.holderId)),
  );
  for (const st of statementList) {
    st.lines.sort((a, b) =>
      cmp(`${a.trackId}|${a.splitId ?? ''}`, `${b.trackId}|${b.splitId ?? ''}`),
    );
    st.sharePpm =
      pool > 0n ? Number(((st.amountMinor + st.heldAmountMinor) * 1_000_000n) / pool) : 0;
  }

  return {
    netRevenueMinor: net,
    platformShareMinor: platformShare,
    poolMinor: pool,
    totalCountedPlays: totalCounted,
    totalHeldPlays: totalHeld,
    roundingRemainderMinor: pool - distributed,
    tracks: trackResults,
    statements: statementList,
  };
}

/** Kanonik JSON (kalitlar saralangan, BigInt — satr) — xesh uchun. */
export function canonicalJson(v: unknown): string {
  if (typeof v === 'bigint') return JSON.stringify(v.toString());
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (v instanceof Map)
    return canonicalJson(
      Object.fromEntries([...v.entries()].sort(([a], [b]) => cmp(String(a), String(b)))),
    );
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const keys = Object.keys(v as object)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

/**
 * Kirimlar xeshi: davr, konfiguratsiya (cutoff'siz — u faqat chegarani belgilaydi), daromad qatorlari, hold'lar,
 * split'lar, kirgan hodisalarning max(received_at) va tinglash agregatlari. Bir xil xesh → bir xil natija.
 */
export function computeInputsHash(input: {
  month: string;
  config: RoyaltyConfigSnapshot;
  revenue: RevenueLine[];
  holds: Array<{ id: string; trackId: string; validFrom: Date; validTo: Date | null }>;
  splits: Array<{
    id: string;
    trackId: string;
    holderType: string;
    holderId: string;
    shareBps: number;
    validFrom: Date;
    validTo: Date | null;
  }>;
  maxReceivedAt: Date | null;
  tracks: TrackPlayTotals[];
  segments: PlaySegment[];
}): string {
  const { cutoffAt: _cutoff, ...config } = input.config;
  const payload = {
    month: input.month,
    config,
    revenue: [...input.revenue].sort((a, b) => cmp(a.id, b.id)),
    holds: [...input.holds].sort((a, b) => cmp(a.id, b.id)),
    splits: [...input.splits].sort((a, b) => cmp(a.id, b.id)),
    maxReceivedAt: input.maxReceivedAt,
    tracks: [...input.tracks].sort((a, b) => cmp(a.trackId, b.trackId)),
    segments: [...input.segments].sort((a, b) =>
      cmp(`${a.trackId}|${segKey(a)}`, `${b.trackId}|${segKey(b)}`),
    ),
  };
  return createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

/** Natija xeshi (determinizm testi va CLI `verify` uchun). */
export function resultFingerprint(r: RoyaltyResult): string {
  return createHash('sha256').update(canonicalJson(r)).digest('hex');
}

// ---------------------------------------------------------------- daromadni tan olish

export interface RecognitionSlice {
  periodMonth: string;
  grossMinor: bigint;
  feesMinor: bigint;
  taxesMinor: bigint;
}

/**
 * To'lovni Toshkent oylari bo'yicha teng bo'laklarga bo'lish (yillik tarif — 12 oy). Qoldiq eng katta qoldiq
 * usulida birinchi oylarga — Σ bo'laklar = to'lov summasi aniq.
 */
export function sliceRevenue(input: {
  startMonth: string;
  months: number;
  grossMinor: bigint;
  feesMinor: bigint;
  taxesMinor: bigint;
}): RecognitionSlice[] {
  if (!Number.isInteger(input.months) || input.months < 1 || input.months > 120)
    throw new RangeError('months 1..120');
  const months: string[] = [];
  let m = input.startMonth;
  for (let i = 0; i < input.months; i++) {
    months.push(m);
    m = addMonths(m, 1);
  }
  // Kalit tartibi: oy satri (YYYY-MM-01) — qoldiq birinchi oylarga tushadi.
  const w = months.map((k) => ({ key: k, weight: 1n }));
  const g = largestRemainder(input.grossMinor, w);
  const f = largestRemainder(input.feesMinor, w);
  const t = largestRemainder(input.taxesMinor, w);
  return months.map((k) => ({
    periodMonth: k,
    grossMinor: g.get(k)!,
    feesMinor: f.get(k)!,
    taxesMinor: t.get(k)!,
  }));
}

export function addMonths(month: string, n: number): string {
  const [y, mo] = month.split('-').map(Number);
  const idx = y * 12 + (mo - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}-01`;
}

/**
 * Billing davri → tan olinadigan oylar soni (BillingPeriod: day/week/month/year). Kunlik/haftalik paketlar
 * oydan qisqa — to'liq to'lov oyida tan olinadi (1).
 */
export function billingMonths(period: string, intervalCount: number): number {
  const n = Math.max(1, intervalCount);
  if (period === 'month') return n;
  if (period === 'year') return 12 * n;
  return 1;
}
