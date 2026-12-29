/** Qoʻshiqni aytganlar va daromad ulushi. Birinchisi — asosiy sanʼatkor. */
import type { ReleaseDetail } from '@zornavo/shared';

export interface RosterItem {
  id: string;
  name: string;
  /** Foiz, matn koʻrinishida ("50", "33,33"). */
  percent: string;
}
export interface Roster {
  artists: RosterItem[];
  /** Ulush leybl yoki boshqa odamga ham berilgan: bu yerda koʻrsatilmaydi va oʻzgarmaydi. */
  locked?: boolean;
}
/** Asosiy va 10 tagacha birga aytgan sanʼatkor. */
export const ROSTER_MAX = 11;

const bps = (percent: string): number => {
  const v = percent.trim().replace(',', '.');
  return /^\d{1,3}(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : NaN;
};
const text = (b: number) => String(b / 100).replace('.', ',');

/** Teng boʻlinadi; qoldiq birinchisiga (33,34 / 33,33 / 33,33). */
export function equalShares(list: { id: string; name: string }[]): RosterItem[] {
  const each = Math.floor(10000 / Math.max(1, list.length));
  return list.map(({ id, name }, i) => ({
    id,
    name,
    percent: text(i ? each : 10000 - each * (list.length - 1)),
  }));
}
/** Yigʻindi (foiz). Notoʻgʻri yozilgan boʻlsa NaN. */
export const totalPercent = (r: Roster) => r.artists.reduce((a, x) => a + bps(x.percent), 0) / 100;
export const sharesOk = (r: Roster) =>
  !!r.locked || r.artists.length < 2 || totalPercent(r) === 100;

/** API koʻrinishi: 0% yuborilmaydi; hammasi asosiy sanʼatkorga boʻlsa — boʻlinish yoʻq (boʻsh roʻyxat). */
export function toShares(r: Roster): { artistId: string; shareBps: number }[] {
  if (r.artists.length < 2) return [];
  const list = r.artists
    .map((x) => ({ artistId: x.id, shareBps: bps(x.percent) }))
    .filter((x) => x.shareBps > 0);
  return list.length === 1 && list[0]!.artistId === r.artists[0]!.id ? [] : list;
}
export const featuredIds = (r: Roster) => r.artists.slice(1).map((x) => x.id);
export const rosterKey = (r: Roster) =>
  JSON.stringify([
    r.artists.map((x) => x.id),
    !!r.locked,
    r.locked ? [] : toShares(r).map((s) => `${s.artistId}:${s.shareBps}`),
  ]);

/** Saqlangan qoʻshiqdan: ulush belgilanmagan boʻlsa pul asosiy sanʼatkorniki (100 / 0). */
export function rosterOf(r: ReleaseDetail, t: ReleaseDetail['tracks'][number]): Roster {
  const list = [r.primaryArtist, ...(t.featuredArtists ?? [])];
  const splits = t.splits ?? [];
  const locked =
    !!r.publisherLabel || splits.some((s) => !s.artistId || !list.some((a) => a.id === s.artistId));
  return {
    artists: list.map((a, i) => ({
      id: a.id,
      name: a.name,
      percent: text(
        splits.length && !locked
          ? (splits.find((s) => s.artistId === a.id)?.shareBps ?? 0)
          : i
            ? 0
            : 10000,
      ),
    })),
    ...(locked ? { locked } : {}),
  };
}
/** Relizdagi eng koʻp uchragan tarkib — umumiy; undan farq qilgan qoʻshiqlar oʻzinikini saqlaydi. */
export function commonRoster(list: Roster[]): Roster | undefined {
  const count = new Map<string, number>();
  for (const r of list) count.set(rosterKey(r), (count.get(rosterKey(r)) ?? 0) + 1);
  const top = Math.max(0, ...count.values());
  return list.find((r) => count.get(rosterKey(r)) === top);
}
