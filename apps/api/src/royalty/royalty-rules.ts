/**
 * Royalti hisobining sof qoidalari (DB'siz, unit-test qilinadi). Batafsil: docs/DB.md "Royalti".
 *
 * - Royalti oyi — Asia/Tashkent kalendar oyi (UTC+5, yozgi vaqt yo'q). Hovuz valyutasi faqat UZS.
 * - Kechikkan hodisa: play_events.received_at davr yopilgan vaqtdan (closedAt) keyin bo'lsa, hodisa o'z oyiga
 *   emas, keyingi ochiq davrga "late_events" tuzatmasi sifatida kiradi (yopilgan hisobotlar o'zgarmaydi).
 * - To'lovchi: ijro vaqtida amal qilgan track_rights_splits; ular bo'lmasa — play_events'dagi huquq egasi snapshot'i.
 * - Har trek uchun bir vaqt nuqtasidagi ulushlar yig'indisi 10000 bps bo'lishi shart (run ichida tekshiriladi).
 */
export const ROYALTY_TZ = 'Asia/Tashkent';
export const POOL_CURRENCY = 'UZS';
const TASHKENT_OFFSET_MS = 5 * 3600_000;

/** Toshkent vaqti bo'yicha oy boshi, 'YYYY-MM-01'. */
export function tashkentMonth(d: Date): string {
  const local = new Date(d.getTime() + TASHKENT_OFFSET_MS);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

/** Toshkent oyi chegaralari UTC'da: [start, end). */
export function tashkentMonthRange(month: string): { start: Date; end: Date } {
  const [y, m] = month.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1) - TASHKENT_OFFSET_MS);
  const end = new Date(Date.UTC(y, m, 1) - TASHKENT_OFFSET_MS);
  return { start, end };
}

export interface PeriodState {
  /** 'YYYY-MM-01' */
  month: string;
  closedAt: Date | null;
}

/**
 * Hodisa qaysi davr hisobiga kiradi. Davr ro'yxatida yo'q oy — hali ochilmagan (ochiq deb hisoblanadi).
 */
export function attributePlay(
  occurredAt: Date,
  receivedAt: Date,
  periods: PeriodState[],
): { month: string; late: boolean } {
  const own = tashkentMonth(occurredAt);
  const byMonth = new Map(periods.map((p) => [p.month, p]));
  const closedBefore = (m: string) => {
    const p = byMonth.get(m);
    return Boolean(p?.closedAt && p.closedAt.getTime() < receivedAt.getTime());
  };
  if (!closedBefore(own)) return { month: own, late: false };
  let m = own;
  do {
    m = nextMonth(m);
  } while (closedBefore(m));
  return { month: m, late: true };
}

export function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

export interface SplitWindow {
  trackId: string;
  shareBps: number;
  validFrom: Date;
  validTo: Date | null;
}

/**
 * Davr oralig'ida har trekning ulushlari har bir vaqt nuqtasida 10000 bps ekanini tekshiradi.
 * Qaytaradi: muammoli trek ID'lari (bo'sh — hammasi to'g'ri). Split'i umuman yo'q trek — snapshot egasi, xato emas.
 */
export function invalidSplitTracks(splits: SplitWindow[], from: Date, to: Date): string[] {
  const byTrack = new Map<string, SplitWindow[]>();
  for (const s of splits) {
    if (s.validFrom >= to || (s.validTo && s.validTo <= from)) continue;
    byTrack.set(s.trackId, [...(byTrack.get(s.trackId) ?? []), s]);
  }
  const bad: string[] = [];
  for (const [trackId, list] of byTrack) {
    // Tekshiruv nuqtalari: davr boshi va har bir oyna chegarasi (oralig'ida yig'indi o'zgarmaydi).
    const points = new Set<number>([from.getTime()]);
    for (const s of list) {
      if (s.validFrom > from && s.validFrom < to) points.add(s.validFrom.getTime());
      if (s.validTo && s.validTo > from && s.validTo < to) points.add(s.validTo.getTime());
    }
    for (const p of points) {
      const active = list.filter(
        (s) => s.validFrom.getTime() <= p && (!s.validTo || s.validTo.getTime() > p),
      );
      const sum = active.reduce((acc, s) => acc + s.shareBps, 0);
      // Bu nuqtada split yo'q bo'lsa — snapshot egasiga; qisman bo'lsa — xato.
      if (active.length && sum !== 10_000) {
        bad.push(trackId);
        break;
      }
    }
  }
  return bad;
}

/**
 * Pro-rata taqsimot (butun sonli, yaxlitlash qoldig'i alohida): amount_i = floor(pool × plays_i / total).
 * Held tinglashlar maxrajga kiradi (summasi escrow'ga), excluded kirmaydi — chaqiruvchi tayyorlab beradi.
 */
export function proRata(
  poolMinor: bigint,
  plays: Map<string, bigint>,
): { amounts: Map<string, bigint>; remainder: bigint } {
  const total = [...plays.values()].reduce((a, b) => a + b, 0n);
  const amounts = new Map<string, bigint>();
  if (total === 0n) return { amounts, remainder: poolMinor };
  let used = 0n;
  for (const [k, p] of plays) {
    const a = (poolMinor * p) / total;
    amounts.set(k, a);
    used += a;
  }
  return { amounts, remainder: poolMinor - used };
}

export interface PlayWindow {
  /** Hodisa sodir bo'lgan oy (occurred_at oralig'i). */
  month: string;
  start: Date;
  end: Date;
  /** received_at > shu (kechikkan hodisa: oy va oraliq oylar yopilgan vaqtlarning eng kechi). */
  receivedAfter: Date | null;
  /** received_at <= shu (o'z oyi yopilgan bo'lsa — yopilish vaqti). */
  receivedAtOrBefore: Date | null;
  late: boolean;
}

/**
 * `target` oy run'iga kiradigan hodisa oynalari (attributePlay qoidasining SQL uchun teskari ko'rinishi):
 * - o'z oyi: occurred_at ∈ target, received_at ≤ target.closedAt (yopilmagan bo'lsa chegarasiz);
 * - kechikkan: oldingi X oy (lookback ichida) yopilgan va X..target−1 oylarining hammasi yopilgan bo'lsa,
 *   occurred_at ∈ X, received_at > max(closedAt(X..target−1)) va ≤ target.closedAt.
 * Qabul oynasi 14 kun bo'lgani uchun 3 oylik lookback yetarli.
 */
export function playWindowsFor(
  target: string,
  periods: PeriodState[],
  lookbackMonths = 3,
): PlayWindow[] {
  const byMonth = new Map(periods.map((p) => [p.month, p]));
  const targetClosed = byMonth.get(target)?.closedAt ?? null;
  const out: PlayWindow[] = [
    {
      month: target,
      ...tashkentMonthRange(target),
      receivedAfter: null,
      receivedAtOrBefore: targetClosed,
      late: false,
    },
  ];
  for (let back = 1; back <= lookbackMonths; back++) {
    let x = target;
    for (let i = 0; i < back; i++) x = prevMonth(x);
    // X va X dan target'gacha bo'lgan barcha oylar yopilgan bo'lishi kerak.
    let maxClosed: Date | null = null;
    let ok = true;
    for (let m = x; m !== target; m = nextMonth(m)) {
      const c = byMonth.get(m)?.closedAt;
      if (!c) {
        ok = false;
        break;
      }
      if (!maxClosed || c > maxClosed) maxClosed = c;
    }
    if (!ok || !maxClosed) continue;
    if (targetClosed && targetClosed <= maxClosed) continue;
    out.push({
      month: x,
      ...tashkentMonthRange(x),
      receivedAfter: maxClosed,
      receivedAtOrBefore: targetClosed,
      late: true,
    });
  }
  return out;
}

export function prevMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, '0')}-01`;
}
