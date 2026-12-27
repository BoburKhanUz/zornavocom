import { useEffect } from 'react';
import { filterExplicit } from '@/lib/explicit';
import { playTracks, resolveUrls } from '@/features/playback';
import { oqimT } from '@/oqim/i18n';
import { playerStore } from '@/player';
import { useSettings } from '@/stores/settings';
import { socialApi } from './api';
import { createRadio } from './radio';

/**
 * Radio — bepul "To'lqin" dvigateli (oqim huquqi bo'lmaganda `src/oqim/wave.ts` shuni ishlatadi). Manba nomi
 * oqimdagi kabi "To'lqin: {nom}", tinglash hodisalari `source: 'radio'`.
 */
export const radio = createRadio({
  start: socialApi.startRadio,
  next: socialApi.radioNext,
  label: (title) => oqimT('seedSource', { title }),
  player: {
    getState: () => playerStore.getState(),
    playQueue: (tracks, source, contextId) =>
      playTracks(tracks, 0, { source, playSource: 'radio', contextId }),
    continueWith: async (tracks, source, contextId) => {
      const s = playerStore.getState();
      for (let i = s.queue.length - 1; i > s.index; i--)
        await playerStore.getState().removeFromQueue(i);
      const visible = filterExplicit(tracks, useSettings.getState().hideExplicit);
      for (const item of await resolveUrls(visible)) await playerStore.getState().addToQueue(item);
      playerStore.setState({ source, playSource: 'radio', contextId });
    },
    append: async (tracks) => {
      const visible = filterExplicit(tracks, useSettings.getState().hideExplicit);
      for (const item of await resolveUrls(visible)) await playerStore.getState().addToQueue(item);
    },
  },
});

/** Ildiz maketida bir marta: pleyer holatini kuzatib radio navbatini to'ldiradi. */
export function useRadioAutoTopUp() {
  useEffect(() => playerStore.subscribe(() => void radio.topUp()), []);
}

export function RadioAutoTopUp() {
  useRadioAutoTopUp();
  return null;
}
