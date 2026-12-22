'use client';

import type { PlaySource, TrackSummary } from '@zornavo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { usePlayer, getPlayerStore } from '@/stores/player-instance';
import { isAuthed } from '@/stores/auth';
import { useUi } from '@/stores/ui';

/**
 * Albom/pleylist/artist kartasidagi "Tinglash" tugmasi: shu kontekst ijroda bo'lsa pauza,
 * aks holda treklarni yuklab (kesh orqali) navbatga qo'yadi.
 */
export function usePlayContext(
  contextId: string,
  source: PlaySource,
  load: () => Promise<TrackSummary[]>,
  queryKey: readonly unknown[],
) {
  const qc = useQueryClient();
  const active = usePlayer((s) => s.contextId === contextId && s.queue.length > 0);
  const playing = usePlayer((s) => s.contextId === contextId && s.isPlaying);
  const [loading, setLoading] = useState(false);

  const toggle = useCallback(async () => {
    const player = getPlayerStore().getState();
    if (active) {
      await player.togglePlay();
      return;
    }
    if (!isAuthed()) {
      useUi.getState().openLogin('play');
      return;
    }
    setLoading(true);
    try {
      const tracks = await qc.fetchQuery({
        queryKey: [...queryKey, 'tracks'],
        queryFn: load,
        staleTime: 60_000,
      });
      await player.playQueue(tracks, 0, source, contextId);
    } finally {
      setLoading(false);
    }
  }, [active, qc, queryKey, load, source, contextId]);

  return { playing, loading, toggle };
}
