import { useEffect } from 'react';
import { filterExplicit } from '@/lib/explicit';
import { logger } from '@/lib/logger';
import { playTracks, resolveUrls } from '@/features/playback';
import { playerStore } from '@/player';
import { useSettings } from '@/stores/settings';
import { toast } from '@/stores/toast';
import { apiErrorText } from '@/i18n';
import { isApiError } from '@/api/errors';
import { socialApi } from './api';
import { socialT } from './i18n';
import { createRadio } from './radio';

export const radio = createRadio({
  start: socialApi.startRadio,
  next: socialApi.radioNext,
  label: (title) => socialT('radioSource', { title }),
  player: {
    getState: () => playerStore.getState(),
    playQueue: (tracks, source) => playTracks(tracks, 0, { source }),
    append: async (tracks) => {
      const visible = filterExplicit(tracks, useSettings.getState().hideExplicit);
      for (const item of await resolveUrls(visible)) await playerStore.getState().addToQueue(item);
    },
  },
});

/** Menyudan radio boshlash: xabar va xatolar bilan. */
export async function startRadioWithToast(seedType: 'track' | 'artist', seedId: string) {
  try {
    const title = await radio.start(seedType, seedId);
    toast(title ? { message: socialT('radioStarted', { title }), tone: 'success' } : { message: socialT('radioFailed'), tone: 'error' });
  } catch (e) {
    logger.warn('radio start failed', e);
    toast({ message: (isApiError(e) ? apiErrorText(e.code) : null) ?? socialT('radioFailed'), tone: 'error' });
  }
}

/** Ildiz maketida bir marta: pleyer holatini kuzatib radio navbatini to'ldiradi. */
export function useRadioAutoTopUp() {
  useEffect(() => playerStore.subscribe(() => void radio.topUp()), []);
}

export function RadioAutoTopUp() {
  useRadioAutoTopUp();
  return null;
}
