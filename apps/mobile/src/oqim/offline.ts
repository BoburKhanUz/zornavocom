import type { TrackSummary } from '@zornavo/shared';
import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { ERROR_CODES, isApiError } from '@/api/errors';
import { playTracks } from '@/features/playback';
import { filterExplicit } from '@/lib/explicit';
import { getOfflineStore } from '@/lib/offline';
import type { OfflineLicenseState } from '@/lib/offline/store';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { oqimT } from './i18n';

/** Yuklab olinganlar navbati (Kutubxona → "Yuklab olinganlar" bilan bir xil kontekst). */
export const DOWNLOADS_CONTEXT = 'downloads';

/** Internet bormi (`OfflineBanner` NetInfo holatini `onlineManager` ga yozadi). */
export const useOnline = (): boolean =>
  useSyncExternalStore(
    (l) => onlineManager.subscribe(l),
    () => onlineManager.isOnline(),
    () => true,
  );

/** So'rov serverga yetib bormadimi (aloqa bor deb ko'rinib, aslida yo'q bo'lgan holat). */
export const isNetworkError = (e: unknown): boolean =>
  isApiError(e) && e.code === ERROR_CODES.network;

/** `expired` — fayllar bor, lekin litsenziyasini internetda yangilash kerak. */
export type OfflineMix = { tracks: TrackSummary[]; status: 'ok' | 'empty' | 'expired' };

/** Internetsiz ijro etsa bo'ladigan yuklamalar, aralash tartibda (sof funksiya). */
export function pickOfflineMix(
  ids: readonly string[],
  deps: {
    track: (id: string) => TrackSummary | undefined;
    state: (id: string) => OfflineLicenseState;
    hideExplicit: boolean;
    random?: () => number;
  },
): OfflineMix {
  const random = deps.random ?? Math.random;
  const known = filterExplicit(
    ids.map(deps.track).filter((t): t is TrackSummary => Boolean(t)),
    deps.hideExplicit,
  );
  const tracks = known.filter((t) => deps.state(t.id) === 'valid');
  if (!tracks.length) return { tracks, status: known.length ? 'expired' : 'empty' };
  for (let i = tracks.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [tracks[i], tracks[j]] = [tracks[j]!, tracks[i]!];
  }
  return { tracks, status: 'ok' };
}

/** Internet yo'q paytda "Mening to'lqinim": yuklab olingan qo'shiqlar aralash ijro etiladi. */
export async function playOfflineMix(): Promise<OfflineMix['status']> {
  const store = getOfflineStore();
  if (!store) return 'empty';
  const { trackCache, likedTracks } = useLibrary.getState();
  const mix = pickOfflineMix(store.list(), {
    track: (id) => likedTracks[id] ?? trackCache[id],
    state: (id) => store.licenseState(id),
    hideExplicit: useSettings.getState().hideExplicit,
  });
  if (mix.status === 'ok')
    await playTracks(mix.tracks, 0, {
      source: oqimT('offlineSource'),
      playSource: 'library',
      contextId: DOWNLOADS_CONTEXT,
    });
  return mix.status;
}
