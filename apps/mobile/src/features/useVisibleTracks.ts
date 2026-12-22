import type { TrackSummary } from '@zornavo/shared';
import { useMemo } from 'react';
import { filterExplicit } from '@/lib/explicit';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';

/** 18+ filtri va lokal layk holati qo'llangan treklar. */
export function useVisibleTracks(tracks: TrackSummary[] | undefined): TrackSummary[] {
  const hide = useSettings((s) => s.hideExplicit);
  const liked = useLibrary((s) => s.likedIds);
  return useMemo(() => {
    const set = new Set(liked);
    return filterExplicit(tracks ?? [], hide).map((t) => ({ ...t, liked: set.has(t.id) }));
  }, [tracks, hide, liked]);
}
