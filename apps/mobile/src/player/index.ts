import { useStore } from 'zustand';
import { getOfflineStore } from '@/lib/offline';
import { createOfflinePlaybackWindow } from '@/lib/offline/playbackWindow';
import { useSettings } from '@/stores/settings';
import { listenerApi } from '@/api/listener';
import { createSkipAuthorizer } from '@/features/listener/skipLimit';
import { Platform } from 'react-native';
import { createAudioFx } from '@/features/audioFx';
import { nativeAudioFx } from '../../modules/zornavo-audio-fx';
import { createStreamResolver } from '@/lib/streamUrls';
import { rememberKeyToken } from '@/lib/streamKeyTokens';
import { getInstallId } from '@/auth/deviceId';
import { createEngine } from './engine';
import { useFreeTier } from '@/stores/freeTier';
import {
  createPlayerStore,
  remoteControlsFor,
  type PlayerActions,
  type PlayerState,
} from './store';

export const playerEngine = createEngine();
const offlineStore = getOfflineStore();
/** Offline ijro oynasi (faqat native): shifrsiz nusxa faqat joriy + keyingi trek uchun. Web — null. */
export const offlineWindow = offlineStore ? createOfflinePlaybackWindow(offlineStore) : null;
/** CDN havolalari kechiktirib olinadi va muddati o'tganda yangilanadi (`lib/streamUrls.ts`). */
/** Oqim + kalit tokeni (faqat xotirada; native pleyer kalit so'roviga sarlavha sifatida qo'shadi — `lib/streamKeyTokens.ts`). */
const fetchStream = async (trackId: string, opts: { skip?: boolean } = {}) => {
  const r = await listenerApi.stream(trackId, opts);
  rememberKeyToken(trackId, r.keyToken, r.keyToken ? await getInstallId().catch(() => null) : null);
  return r;
};
export const streamResolver = createStreamResolver({ fetch: (trackId) => fetchStream(trackId) });
export const playerStore = createPlayerStore({
  engine: playerEngine,
  // Avval offline nusxa (belgi bo'lsa ochiladi), aks holda CDN havolasi (belgi yoki eskirgan bo'lsa olinadi).
  prepare: async (item) =>
    (offlineWindow ? await offlineWindow.prepare(item) : null) ?? streamResolver.resolve(item),
  // CDN 401/403 (muddati o'tgan imzo) — qayta imzolab bir marta takrorlash.
  recover: (item) => streamResolver.resolve(item, { force: true }),
  authorizeSkip: createSkipAuthorizer(fetchStream),
  // Bepul tarif: to'plamlarda faqat aralash ijro, "bittasini takrorlash" yo'q (`free_shuffle_only`).
  shuffleOnly: () => useFreeTier.getState().shuffleOnly,
  onPremiumRequired: (reason) => useFreeTier.getState().openUpsell(reason),
});

playerEngine.subscribe((e) => playerStore.getState().handleEngineEvent(e));

// Reklama vaqtida lock screen / bildirishnoma tugmalari: "keyingi" faqat kreativ ruxsat bergach, surish/"oldingi" yo'q.
let remoteKey = '';
playerStore.subscribe((s) => {
  const c = remoteControlsFor(s);
  const key = `${c.next}${c.previous}${c.seek}`;
  if (key === remoteKey) return;
  remoteKey = key;
  void playerEngine.setRemoteControls?.(c).catch(() => undefined);
});

// "Ovozni tenglashtirish" sozlamasi dvigatelga (joriy trekka darhol, keyingilarga trek almashganda)
const applyNormalize = (on: boolean) => void playerEngine.setNormalize?.(on);
applyNormalize(useSettings.getState().normalize);
useSettings.subscribe((s, prev) => {
  if (s.normalize !== prev.normalize) applyNormalize(s.normalize);
});

// Crossfade (native dvigatel: fade-out/fade-in) va ekvalayzer (Android audiofx) — sozlamalardan.
const applyCrossfade = (sec: number) => void playerEngine.setCrossfade?.(sec);
applyCrossfade(useSettings.getState().crossfadeSec);
/** Ekvalayzer: RNTP audio sessiyasi ijro boshlanganda/trek almashganda qayta tekshiriladi. */
export const audioFx = createAudioFx({
  platform: Platform.OS,
  native: nativeAudioFx,
  nativeEngine: Boolean(playerEngine.setCrossfade),
});
audioFx.setPreset(useSettings.getState().eqPreset);
useSettings.subscribe((s, prev) => {
  if (s.crossfadeSec !== prev.crossfadeSec) applyCrossfade(s.crossfadeSec);
  if (s.eqPreset !== prev.eqPreset) audioFx.setPreset(s.eqPreset);
});
playerStore.subscribe((s, prev) => {
  if ((s.status === 'playing' && prev.status !== 'playing') || s.index !== prev.index)
    audioFx.sync();
});

export function usePlayer<T>(selector: (s: PlayerState & PlayerActions) => T): T {
  return useStore(playerStore, selector);
}

export const useCurrentTrack = () =>
  usePlayer((s) => (s.index >= 0 ? (s.queue[s.index] ?? null) : null));
export type { QueueItem, RepeatMode } from './types';
