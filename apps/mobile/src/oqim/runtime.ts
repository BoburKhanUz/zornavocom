import { useEffect } from 'react';
import { filterExplicit } from '@/lib/explicit';
import { playTracks, resolveUrls } from '@/features/playback';
import { playerStore } from '@/player';
import { useSettings } from '@/stores/settings';
import { oqimApi } from './api';
import { createOqim } from './core';
import { oqimT } from './i18n';

export const oqim = createOqim({
  start: oqimApi.start,
  next: oqimApi.next,
  feedback: oqimApi.feedback,
  setDislike: oqimApi.setDislike,
  player: {
    getState: () => playerStore.getState(),
    playQueue: (tracks, contextId) => playTracks(tracks, 0, { source: oqimT('title'), playSource: 'oqim', contextId }),
    append: async (tracks) => {
      const visible = filterExplicit(tracks, useSettings.getState().hideExplicit);
      for (const item of await resolveUrls(visible)) await playerStore.getState().addToQueue(item);
    },
    skip: () => playerStore.getState().next({ userInitiated: true }),
    removeAt: (i) => playerStore.getState().removeFromQueue(i),
  },
});

/** Ildiz maketida bir marta: navbatni to'ldiradi va passiv signallarni yuboradi. */
export function OqimAutoTopUp() {
  useEffect(
    () =>
      playerStore.subscribe((s, prev) => {
        oqim.observe(s, prev);
        void oqim.topUp();
      }),
    [],
  );
  return null;
}
