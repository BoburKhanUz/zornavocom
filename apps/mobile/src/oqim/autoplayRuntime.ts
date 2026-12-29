import { onlineManager } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { resolveUrls } from '@/features/playback';
import { filterExplicit } from '@/lib/explicit';
import { playerStore } from '@/player';
import { socialApi } from '@/social/api';
import { useSettings } from '@/stores/settings';
import { oqimApi } from './api';
import { createAutoplay } from './autoplay';
import { oqimT } from './i18n';
import { DOWNLOADS_CONTEXT, isNetworkError, offlineRound } from './offline';
import type { WaveAccess } from './wave';
import { useWaveAccess } from './waveRuntime';

/** Ildiz maketida bir marta: navbat tugayotganda o'xshash qo'shiqlar bilan davom ettiradi. */
export function Autoplay() {
  const { loading, ...rights } = useWaveAccess();
  const access = useRef<WaveAccess | null>(null);
  useEffect(() => {
    access.current = loading ? null : rights;
  });

  useEffect(() => {
    const autoplay = createAutoplay({
      enabled: () => useSettings.getState().autoplay,
      access: () => access.current,
      online: () => onlineManager.isOnline(),
      isNetworkError,
      startOqim: oqimApi.start,
      startRadio: socialApi.startRadio,
      offline: (currentId) => ({
        tracks: currentId ? offlineRound(currentId) : [],
        context: {
          source: oqimT('offlineSource'),
          playSource: 'library',
          contextId: DOWNLOADS_CONTEXT,
        },
      }),
      label: (title) => oqimT('seedSource', { title }),
      player: {
        getState: () => playerStore.getState(),
        append: async (tracks) => {
          const visible = filterExplicit(tracks, useSettings.getState().hideExplicit);
          for (const item of await resolveUrls(visible))
            await playerStore.getState().addToQueue(item);
        },
        removeAt: (i) => playerStore.getState().removeFromQueue(i),
        setHandover: (h) => playerStore.getState().setHandover(h),
      },
    });
    const run = () => void autoplay.check();
    const offPlayer = playerStore.subscribe(run);
    const offSettings = useSettings.subscribe(run);
    return () => {
      offPlayer();
      offSettings();
    };
  }, []);
  return null;
}
