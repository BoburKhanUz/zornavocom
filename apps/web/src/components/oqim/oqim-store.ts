'use client';

import { create } from 'zustand';
import {
  createWaveGate,
  isWaveSessionGone,
  OQIM_DEFAULT_SETTINGS,
  type OqimFeedbackKind,
  type OqimFilterGroup,
  type OqimSettings,
  type TrackSummary,
  type WaveSeed,
  waveAppend,
} from '@zornavo/shared';
import { api } from '@/lib/api';
import type { PlayerState } from '@/stores/player';
import { getPlayerStore } from '@/stores/player-instance';

/**
 * Oqim ("Mening to'lqinim") klient holati: joriy sessiya, sozlamalar, navbatni avtomatik to'ldirish (≤ 3 trek
 * qolganda — radio bilan bir xil naqsh) va pleyer o'tishlaridan passiv signal (skip/complete) yuborish.
 */
export const OQIM_LOW_WATER = 3;
export const oqimContextId = (sessionId: string) => `oqim:${sessionId}`;

interface OqimState {
  sessionId: string | null;
  settings: OqimSettings;
  relaxed: OqimFilterGroup[];
  fetching: boolean;
  starting: boolean;
  /** "To'lqin" urug'i — trek/artist/albom (oddiy start — null). */
  seed: WaveSeed | null;
  set(p: Partial<Omit<OqimState, 'set'>>): void;
}
export const useOqim = create<OqimState>()((set) => ({
  sessionId: null,
  settings: OQIM_DEFAULT_SETTINGS,
  relaxed: [],
  fetching: false,
  starting: false,
  seed: null,
  set: (p) => set(p),
}));

/** Pleyer hozir shu oqim sessiyasini ijro etyaptimi. */
export function isOqimPlaying(
  p: Pick<PlayerState, 'source' | 'contextId'> = getPlayerStore().getState(),
): boolean {
  const sid = useOqim.getState().sessionId;
  return Boolean(sid) && p.source === 'oqim' && p.contextId === oqimContextId(sid!);
}

export async function startOqim(
  settings: OqimSettings,
): Promise<{ count: number; relaxed: OqimFilterGroup[] }> {
  useOqim.getState().set({ starting: true, settings });
  try {
    const batch = await api.oqim.start(settings);
    useOqim.getState().set({
      sessionId: batch.sessionId,
      settings: batch.settings,
      relaxed: batch.relaxed,
      seed: null,
    });
    if (batch.tracks.length) {
      await getPlayerStore()
        .getState()
        .playQueue(batch.tracks, 0, 'oqim', oqimContextId(batch.sessionId));
    }
    return { count: batch.tracks.length, relaxed: batch.relaxed };
  } finally {
    useOqim.getState().set({ starting: false });
  }
}

/**
 * "Shu trekdan to'lqin": oqim urug' trek atrofida (`POST /oqim/start {seedTrackId}`). Urug' hozir ijroda bo'lsa —
 * to'xtamaydi: undan keyingi navbat oqim treklari bilan almashtiriladi; aks holda urug' + oqim ijro etiladi.
 */
export async function startOqimFromTrack(
  seed: TrackSummary,
  settings: OqimSettings,
): Promise<{ count: number; relaxed: OqimFilterGroup[] }> {
  useOqim.getState().set({ starting: true, settings });
  try {
    const batch = await api.oqim.start(settings, { type: 'track', id: seed.id });
    const tracks = batch.tracks.filter((t) => t.id !== seed.id);
    useOqim.getState().set({
      sessionId: batch.sessionId,
      settings: batch.settings,
      relaxed: batch.relaxed,
      seed: { type: 'track', id: seed.id, title: seed.title },
    });
    const store = getPlayerStore();
    const p = store.getState();
    const ctx = oqimContextId(batch.sessionId);
    if (p.queue[p.index]?.track.id === seed.id) {
      p.clearUpcoming();
      for (const t of tracks) store.getState().addToQueue(t);
      store.setState({ source: 'oqim', contextId: ctx });
    } else {
      await p.playQueue([seed, ...tracks], 0, 'oqim', ctx);
    }
    return { count: tracks.length, relaxed: batch.relaxed };
  } finally {
    useOqim.getState().set({ starting: false });
  }
}

/** "Artistdan / Albomdan to'lqin": oqim artist yoki albom atrofida (`seedArtistId` / `seedAlbumId`). */
export async function startOqimFromSeed(
  seed: WaveSeed & { type: 'artist' | 'album' },
  settings: OqimSettings,
): Promise<{ count: number; relaxed: OqimFilterGroup[] }> {
  useOqim.getState().set({ starting: true, settings });
  try {
    const batch = await api.oqim.start(settings, { type: seed.type, id: seed.id });
    useOqim.getState().set({
      sessionId: batch.sessionId,
      settings: batch.settings,
      relaxed: batch.relaxed,
      seed: batch.seed ?? seed,
    });
    if (batch.tracks.length)
      await getPlayerStore()
        .getState()
        .playQueue(batch.tracks, 0, 'oqim', oqimContextId(batch.sessionId));
    return { count: batch.tracks.length, relaxed: batch.relaxed };
  } finally {
    useOqim.getState().set({ starting: false });
  }
}

const gate = createWaveGate();

export async function topUpOqim(): Promise<void> {
  const o = useOqim.getState();
  const player = getPlayerStore().getState();
  if (!o.sessionId || o.fetching || !isOqimPlaying(player)) return;
  if (player.queue.length - player.index - 1 > OQIM_LOW_WATER) return;
  const at = player.queue[player.index]?.key ?? '';
  if (!gate.ready(at)) return;
  const sid = o.sessionId;
  o.set({ fetching: true });
  try {
    const batch = await api.oqim.next(sid);
    const p = getPlayerStore().getState();
    if (useOqim.getState().sessionId !== sid || !isOqimPlaying(p)) return;
    const more = waveAppend(
      batch.tracks,
      p.queue.slice(p.index).map((q) => q.track.id),
    );
    if (!more.length) gate.miss(at);
    for (const t of more) p.addToQueue(t);
    useOqim.getState().set({ relaxed: batch.relaxed });
  } catch (e) {
    // Sessiya muddati tugagan / huquq yo'q — oqim to'xtaydi; aloqa uzilishi — birozdan keyin qayta so'raladi.
    if (isWaveSessionGone(e)) useOqim.getState().set({ sessionId: null });
    else gate.miss(at);
  } finally {
    useOqim.getState().set({ fetching: false });
  }
}

export async function sendOqimFeedback(trackId: string, kind: OqimFeedbackKind, positionMs = 0) {
  const sid = useOqim.getState().sessionId;
  if (!sid) return null;
  return api.oqim.feedback(sid, { trackId, kind, positionMs: Math.max(0, Math.round(positionMs)) });
}

/**
 * "Yoqmadi" (doimiy) yoki "Bu oqimda kamroq" (faqat sessiya): signal yuboriladi va trek o'tkazib yuboriladi.
 * Qaror: bu odatiy skip sifatida hisoblanadi (bepul tarif skip limiti; docs/OQIM.md). Limit tugagan bo'lsa
 * pleyer trekni davom ettiradi, lekin signal baribir saqlanadi.
 */
export async function rejectCurrent(kind: 'dislike' | 'less_like_this'): Promise<void> {
  const store = getPlayerStore();
  const p = store.getState();
  const track = p.queue[p.index]?.track;
  if (!track) return;
  if (isOqimPlaying(p)) {
    markHandled(track.id);
    await sendOqimFeedback(track.id, kind, p.position * 1000);
  } else if (kind === 'dislike') {
    await api.oqim.setDislike(track.id, true);
  }
  await store.getState().next();
}

/** Track menyusi: istalgan trek uchun doimiy "yoqmadi". */
export async function dislikeTrack(track: TrackSummary): Promise<void> {
  const p = getPlayerStore().getState();
  if (p.queue[p.index]?.track.id === track.id) return rejectCurrent('dislike');
  await api.oqim.setDislike(track.id, true);
  // Navbatdagi nusxalarni olib tashlaymiz (oqim sessiyasida — server ham chiqaradi).
  const s = getPlayerStore().getState();
  for (let i = s.queue.length - 1; i > s.index; i--)
    if (s.queue[i]!.track.id === track.id) s.removeAt(i);
}

// Faol signal yuborilgan trek uchun keyingi o'tishda passiv "skip" qayta yuborilmaydi.
let handled: string | null = null;
const markHandled = (id: string) => {
  handled = id;
};

// Passiv signal yangi trek yuklangach yuboriladi: skip limiti rad etsa (pleyer oldingi trekka qaytadi) — yuborilmaydi.
let pending: {
  trackId: string;
  kind: OqimFeedbackKind;
  positionMs: number;
  key: string;
  fromKey: string;
} | null = null;

/**
 * Pleyer o'tishlarini kuzatadi: oqim treki tugasa — `complete`, qo'lda o'tkazilsa — `skip` (pozitsiya bilan,
 * server erta skipni aniqlaydi). Testlar uchun alohida eksport.
 */
export function observeTransition(state: PlayerState, prev: PlayerState): void {
  const cur = state.queue[state.index];
  if (pending && cur) {
    if (cur.key === pending.key && !state.isBuffering) {
      const p = pending;
      pending = null;
      void sendOqimFeedback(p.trackId, p.kind, p.positionMs).catch(() => undefined);
    } else if (cur.key === pending.fromKey) {
      pending = null; // skip rad etildi
    }
  }
  const prevItem = prev.queue[prev.index];
  if (
    !prevItem ||
    !cur ||
    prevItem.key === cur.key ||
    prev.source !== 'oqim' ||
    !isOqimPlaying(prev)
  )
    return;
  if (handled === prevItem.track.id) {
    handled = null;
    return;
  }
  const kind: OqimFeedbackKind | null =
    state.lastTransition === 'auto' ? 'complete' : state.lastTransition === 'skip' ? 'skip' : null;
  if (!kind) return;
  pending = {
    trackId: prevItem.track.id,
    kind,
    positionMs: prev.position * 1000,
    key: cur.key,
    fromKey: prevItem.key,
  };
  if (!state.isBuffering) observeTransition(state, state);
}

/** Testlar uchun. */
export function resetOqimObserver(): void {
  pending = null;
  handled = null;
}
