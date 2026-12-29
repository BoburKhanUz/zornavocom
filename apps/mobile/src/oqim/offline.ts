import type { TrackSummary } from '@zornavo/shared';
import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { ERROR_CODES, isApiError } from '@/api/errors';
import { playTracks, resolveUrls } from '@/features/playback';
import { filterExplicit } from '@/lib/explicit';
import { getOfflineStore } from '@/lib/offline';
import type { OfflineLicenseState } from '@/lib/offline/store';
import { playerStore } from '@/player';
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

function currentMix(): OfflineMix {
  const store = getOfflineStore();
  if (!store) return { tracks: [], status: 'empty' };
  const { trackCache, likedTracks } = useLibrary.getState();
  return pickOfflineMix(store.list(), {
    track: (id) => likedTracks[id] ?? trackCache[id],
    state: (id) => store.licenseState(id),
    hideExplicit: useSettings.getState().hideExplicit,
  });
}

/** Keyingi aylanish: hozirgi qo'shiq ketma-ket ikki marta chalinmaydi (boshqasi bo'lsa). */
export const nextRound = (tracks: TrackSummary[], currentId: string): TrackSummary[] =>
  tracks[0]?.id === currentId ? [...tracks.slice(1), tracks[0]] : tracks;

/** Hozirgi qo'shiqdan keyin qo'yiladigan yuklamalar. */
export const offlineRound = (currentId: string): TrackSummary[] =>
  nextRound(currentMix().tracks, currentId);

let looping = false;
/** Internetsiz to'lqin ham tugamaydi: oxirgi qo'shiqda yuklamalar qayta aralashtirilib davomiga qo'shiladi. */
export async function topUpOfflineMix(): Promise<void> {
  const p = playerStore.getState();
  const cur = p.queue[p.index];
  if (looping || !cur || p.index < p.queue.length - 1) return;
  if (p.contextId !== DOWNLOADS_CONTEXT || p.source !== oqimT('offlineSource')) return;
  looping = true;
  try {
    // Litsenziyasi tugaganlar qo'shilmaydi (`pickOfflineMix`).
    for (const item of await resolveUrls(offlineRound(cur.id)))
      await playerStore.getState().addToQueue(item);
  } finally {
    looping = false;
  }
}

/** Internet yo'q paytda "Mening to'lqinim": yuklab olingan qo'shiqlar aralash ijro etiladi. */
export async function playOfflineMix(): Promise<OfflineMix['status']> {
  const mix = currentMix();
  if (mix.status === 'ok')
    await playTracks(mix.tracks, 0, {
      source: oqimT('offlineSource'),
      playSource: 'library',
      contextId: DOWNLOADS_CONTEXT,
    });
  return mix.status;
}
