import type { ModerationCheck } from '@zornavo/shared';

/**
 * Worker yozadigan `moderation_items.auto_checks` JSON shakli (hammasi ixtiyoriy — worker bosqichma-bosqich to'ldiradi).
 * Qiymatlar media_assets ustunlaridan ham olinadi (loudness_lufs, width/height, audio_fingerprint_matches).
 */
export interface AutoChecks {
  isrcConflict?: { trackId: string; isrc: string; conflictingTrackIds: string[] }[] | null;
  loudness?: {
    lufs?: number;
    truePeakDb?: number;
    byTrack?: Record<string, { lufs?: number; truePeakDb?: number }>;
  } | null;
  fingerprint?: { matches?: { trackId?: string; matchedTrackId?: string; score: number }[] } | null;
  cover?: { width?: number; height?: number } | null;
  explicitLyrics?: { detected?: boolean; byTrack?: Record<string, boolean> } | null;
}

export interface TrackCheckInput {
  id: string;
  title: string;
  explicit: boolean;
  lufs: number | null;
  fingerprintScores: number[];
  explicitDetected: boolean | null;
}

/** Chegara qiymatlari (platforma talablari): LUFS va muqova o'lchami. */
export const CHECK_LIMITS = {
  lufsMin: -18,
  lufsMax: -6,
  lufsHardMin: -24,
  lufsHardMax: -3,
  coverMin: 1400,
  coverRecommended: 3000,
  fpFail: 0.9,
  fpWarn: 0.75,
} as const;

const worst = (
  a: ModerationCheck['status'],
  b: ModerationCheck['status'],
): ModerationCheck['status'] =>
  a === 'fail' || b === 'fail' ? 'fail' : a === 'warn' || b === 'warn' ? 'warn' : 'pass';

/** Avto-tekshiruvlar ro'yxati: loudness, fingerprint, muqova, so'kinish (lyrics), ISRC. */
export function buildChecks(input: {
  tracks: TrackCheckInput[];
  cover: { width: number | null; height: number | null } | null;
  isrcConflicts: number;
  needsAudio: boolean;
  needsCover: boolean;
}): ModerationCheck[] {
  const out: ModerationCheck[] = [];
  if (input.needsAudio) {
    let st: ModerationCheck['status'] = 'pass';
    const notes: string[] = [];
    for (const t of input.tracks) {
      if (t.lufs === null) {
        st = worst(st, 'warn');
        notes.push(`${t.title}: o'lchanmagan`);
        continue;
      }
      const s =
        t.lufs < CHECK_LIMITS.lufsHardMin || t.lufs > CHECK_LIMITS.lufsHardMax
          ? 'fail'
          : t.lufs < CHECK_LIMITS.lufsMin || t.lufs > CHECK_LIMITS.lufsMax
            ? 'warn'
            : 'pass';
      st = worst(st, s);
      notes.push(`${t.title}: ${t.lufs.toFixed(1)} LUFS`);
    }
    out.push({ code: 'loudness', status: st, detail: notes.join('; ') || '—' });

    let fp: ModerationCheck['status'] = 'pass';
    const fpNotes: string[] = [];
    for (const t of input.tracks) {
      const max = t.fingerprintScores.length ? Math.max(...t.fingerprintScores) : 0;
      if (max >= CHECK_LIMITS.fpFail) fp = worst(fp, 'fail');
      else if (max >= CHECK_LIMITS.fpWarn) fp = worst(fp, 'warn');
      if (max > 0) fpNotes.push(`${t.title}: ${(max * 100).toFixed(0)}%`);
    }
    out.push({ code: 'fingerprint', status: fp, detail: fpNotes.join('; ') || 'moslik topilmadi' });

    let lx: ModerationCheck['status'] = 'pass';
    const lxNotes: string[] = [];
    for (const t of input.tracks) {
      if (t.explicitDetected && !t.explicit) {
        lx = worst(lx, 'fail');
        lxNotes.push(`${t.title}: so'kinish bor, explicit belgilanmagan`);
      }
    }
    out.push({ code: 'explicit_lyrics', status: lx, detail: lxNotes.join('; ') || "muammo yo'q" });
  }
  if (input.needsCover) {
    const w = input.cover?.width ?? null;
    const h = input.cover?.height ?? null;
    if (w === null || h === null)
      out.push({
        code: 'cover_size',
        status: input.cover ? 'warn' : 'fail',
        detail: input.cover ? "o'lchami hali aniqlanmagan" : "muqova yo'q",
      });
    else {
      const min = Math.min(w, h);
      const st =
        w !== h
          ? 'warn'
          : min >= CHECK_LIMITS.coverRecommended
            ? 'pass'
            : min >= CHECK_LIMITS.coverMin
              ? 'warn'
              : 'fail';
      out.push({
        code: 'cover_size',
        status: min < CHECK_LIMITS.coverMin ? 'fail' : st,
        detail: `${w}×${h}`,
      });
    }
  }
  if (input.isrcConflicts > 0)
    out.push({
      code: 'isrc_conflict',
      status: 'fail',
      detail: `${input.isrcConflicts} ta ISRC boshqa jonli trekda band`,
    });
  return out;
}
