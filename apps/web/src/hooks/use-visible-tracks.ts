'use client';

import type { TrackSummary } from '@zornavo/shared';
import { useMemo } from 'react';
import { useSettings } from '@/stores/settings';

export function useVisibleTracks<T extends { explicit: boolean }>(tracks: T[] | undefined): T[] {
  const hide = useSettings((s) => s.hideExplicit);
  return useMemo(
    () => (tracks ? (hide ? tracks.filter((t) => !t.explicit) : tracks) : []),
    [tracks, hide],
  );
}

export type { TrackSummary };
