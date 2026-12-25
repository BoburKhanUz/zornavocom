/** Leybl roster yordamchilari (ro'yxat va san'atkor sahifasi uchun umumiy). */
import type { LabelArtistRevenue, ReleaseSummary } from '@zornavo/shared';

export const ROSTER_PERM_KEYS = ['canUpload', 'canEditProfile', 'canViewRevenue'] as const;

/** San'atkor sahifasi manzili. */
export const rosterArtistHref = (artistId: string) => `/roster/${encodeURIComponent(artistId)}`;

/** Leybl relizlaridan shu san'atkorniki — yangi (chiqish sanasi, keyin yangilangan vaqt) birinchi. */
export function artistLabelReleases(
  releases: readonly ReleaseSummary[] | undefined,
  artistId: string,
): ReleaseSummary[] {
  return (releases ?? [])
    .filter((r) => r.artistId === artistId)
    .sort(
      (a, b) =>
        (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '') ||
        b.updatedAt.localeCompare(a.updatedAt) ||
        a.id.localeCompare(b.id),
    );
}

/** Daromad ulushi xulosasi (barcha davrlar): null — tasdiqlangan daromad yo'q. */
export function revenueShareSummary(
  data: LabelArtistRevenue | undefined,
): {
  grossUzs: number;
  labelShareUzs: number;
  artistShareUzs: number;
  countedStreams: number;
  labelRatio: number;
} | null {
  const t = data?.totals;
  if (!t || t.grossUzs <= 0) return null;
  return {
    grossUzs: t.grossUzs,
    labelShareUzs: t.labelShareUzs,
    artistShareUzs: t.artistShareUzs,
    countedStreams: t.countedStreams,
    labelRatio: t.labelShareUzs / t.grossUzs,
  };
}
