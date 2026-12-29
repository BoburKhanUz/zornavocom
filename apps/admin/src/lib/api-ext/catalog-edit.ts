import type { AdminReleaseUpdate, ReleaseDetail } from '@zornavo/shared';
import type { ReleaseInfo, ReleaseLang, TrackInfo } from '@/components/release-form';
import { errorCode } from '../errors';
import { commonRoster, featuredIds, rosterKey, rosterOf, toShares, type Roster } from '../roster';

/**
 * Yangi muqova bir necha soniya qayta ishlanadi: API tayyor bo'lguncha `COVER_NOT_READY` qaytaradi.
 * Shu xatoda saqlash qayta uriniladi, boshqa xatolar darhol chiqadi.
 */
export async function saveWhenCoverReady<T>(
  save: () => Promise<T>,
  opts: { attempts?: number; delayMs?: number; onWait?: () => void } = {},
): Promise<T> {
  const { attempts = 45, delayMs = 2000, onWait } = opts;
  for (let i = 1; ; i++) {
    try {
      return await save();
    } catch (e) {
      if (errorCode(e) !== 'COVER_NOT_READY' || i >= attempts) throw e;
      onWait?.();
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

export type EditTrack = TrackInfo & { id: string };
export interface ReleaseForm {
  info: ReleaseInfo;
  roster: Roster;
  tracks: EditTrack[];
}

export function formFromRelease(r: ReleaseDetail): ReleaseForm {
  const names = (t: ReleaseDetail['tracks'][number], role: string) =>
    (t.credits ?? [])
      .filter((c) => c.role === role)
      .map((c) => c.name)
      .join(', ');
  const rosters = r.tracks.map((t) => rosterOf(r, t));
  const roster = commonRoster(rosters) ?? {
    artists: [{ ...r.primaryArtist, percent: '100' }],
  };
  return {
    roster,
    info: {
      title: r.title,
      type: r.type,
      genreId: r.genreId ?? '',
      language: (r.language ?? '') as ReleaseLang | '',
      date: r.releaseDate ?? '',
      copyright: r.copyrightLine ?? '',
    },
    tracks: r.tracks.map((t, i) => ({
      id: t.id,
      title: t.title,
      isrc: t.isrc ?? '',
      composer: names(t, 'composer'),
      lyricist: names(t, 'lyricist'),
      explicit: t.explicit,
      ai: t.ai ?? false,
      own: rosterKey(rosters[i]!) === rosterKey(roster) ? null : rosters[i]!,
    })),
  };
}

const sharesKey = (r: Roster) =>
  toShares(r)
    .map((s) => `${s.artistId}:${s.shareBps}`)
    .sort()
    .join();

const plainIsrc = (v: string) => v.trim().toUpperCase().replace(/-/g, '');

/** Faqat o'zgargan maydonlar: boshqa xodim shu payt o'zgartirgan narsaning ustidan yozilmaydi. */
export function releasePatch(
  was: ReleaseForm,
  now: ReleaseForm,
  coverUploadId?: string | null,
  /** Daromad foizini oʻzgartirish ruxsati bor (`royalty.approve`). */
  canShare = true,
): AdminReleaseUpdate {
  const p: AdminReleaseUpdate = {};
  const a = was.info;
  const b = now.info;
  if (b.title.trim() !== a.title) p.title = b.title.trim();
  if (b.type !== a.type) p.type = b.type;
  if (b.genreId && b.genreId !== a.genreId) p.genreId = b.genreId;
  if (b.language && b.language !== a.language) p.language = b.language;
  if (b.date && b.date !== a.date) p.releaseDate = b.date;
  if (b.copyright.trim() !== a.copyright) p.copyrightLine = b.copyright.trim();
  if (coverUploadId) p.coverUploadId = coverUploadId;
  const old = new Map(was.tracks.map((t) => [t.id, t]));
  const tracks = now.tracks.map((t) => {
    const o = old.get(t.id)!;
    const d: NonNullable<AdminReleaseUpdate['tracks']>[number] = { id: t.id };
    if (t.title.trim() !== o.title) d.title = t.title.trim();
    if (plainIsrc(t.isrc) !== plainIsrc(o.isrc)) d.isrc = plainIsrc(t.isrc);
    for (const k of ['composer', 'lyricist'] as const) if (t[k].trim() !== o[k]) d[k] = t[k].trim();
    for (const k of ['explicit', 'ai'] as const) if (t[k] !== o[k]) d[k] = t[k];
    const ro = o.own ?? was.roster;
    const rn = t.own ?? now.roster;
    const ids = featuredIds(rn);
    if (ids.join() !== featuredIds(ro).join()) d.featuredArtistIds = ids;
    // Qulflangan ulush (leybl, boshqa odam) tegilmaydi; umumiy tarkibdan ham koʻchmaydi
    if (!ro.locked && !rn.locked && canShare && sharesKey(rn) !== sharesKey(ro))
      d.artistShares = toShares(rn);
    return d;
  });
  const moved = now.tracks.some((t, i) => t.id !== was.tracks[i]?.id);
  if (moved || tracks.some((t) => Object.keys(t).length > 1)) p.tracks = tracks;
  return p;
}
