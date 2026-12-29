'use client';

import { createWaveGate, isWaveSessionGone, waveAppend, type RadioSeedType } from '@zornavo/shared';
import { useEffect } from 'react';
import { create } from 'zustand';
import { api } from '@/lib/api';
import { getPlayerStore } from '@/stores/player-instance';

/** Radio: navbat tugashiga yaqin (≤ 3 trek qolganda) keyingi to'plam avtomatik olinadi — cheksiz navbat. */
const LOW_WATER = 3;
export const radioContextId = (sessionId: string) => `radio:${sessionId}`;

interface RadioState {
  sessionId: string | null;
  title: string | null;
  /** Urug' — bepul "To'lqin" (trek/artist/albom) uchun manba nomi. */
  seed: { type: RadioSeedType; id: string; title: string } | null;
  fetching: boolean;
  set(p: Partial<Omit<RadioState, 'set'>>): void;
}
export const useRadio = create<RadioState>()((set) => ({
  sessionId: null,
  title: null,
  seed: null,
  fetching: false,
  set: (p) => set(p),
}));

/** Radio boshlaydi (bepul "To'lqin" dvigateli). @returns to'plamdagi treklar soni. */
export async function startRadio(seedType: RadioSeedType, seedId: string): Promise<number> {
  const batch = await api.social.startRadio(seedType, seedId);
  useRadio.getState().set({
    sessionId: batch.sessionId,
    title: batch.seed.title,
    seed: batch.seed,
    fetching: false,
  });
  if (batch.tracks.length === 0) return 0;
  const store = getPlayerStore();
  const p = store.getState();
  const ctx = radioContextId(batch.sessionId);
  if (seedType === 'track' && p.queue[p.index]?.track.id === seedId) {
    // Urug' trek hozir ijroda — to'xtamaydi (oqimdagi kabi): keyingi navbat radio treklari bilan almashtiriladi.
    p.clearUpcoming();
    for (const t of batch.tracks) if (t.id !== seedId) store.getState().addToQueue(t);
    store.setState({ source: 'radio', contextId: ctx });
  } else {
    await p.playQueue(batch.tracks, 0, 'radio', ctx);
  }
  return batch.tracks.length;
}

/** Pleyer hozir joriy radio sessiyasini ijro etyaptimi. */
export function isRadioPlaying(
  p: { source: string; contextId: string | null } = getPlayerStore().getState(),
): boolean {
  const sid = useRadio.getState().sessionId;
  return Boolean(sid) && p.source === 'radio' && p.contextId === radioContextId(sid!);
}

const gate = createWaveGate();

/** Navbatni kuzatadi; joriy radio sessiyasi ijro etilayotgan bo'lsa va oz qolsa — davomini qo'shadi. */
export async function topUpRadio(): Promise<void> {
  const radio = useRadio.getState();
  const player = getPlayerStore().getState();
  if (!radio.sessionId || radio.fetching) return;
  if (player.source !== 'radio' || player.contextId !== radioContextId(radio.sessionId)) return;
  if (player.queue.length - player.index - 1 > LOW_WATER) return;
  const at = player.queue[player.index]?.key ?? '';
  if (!gate.ready(at)) return;
  const sid = radio.sessionId;
  radio.set({ fetching: true });
  try {
    const batch = await api.social.radioNext(sid);
    const p = getPlayerStore().getState();
    if (useRadio.getState().sessionId !== sid || p.contextId !== radioContextId(sid)) return;
    const more = waveAppend(
      batch.tracks,
      p.queue.slice(p.index).map((q) => q.track.id),
    );
    if (!more.length) gate.miss(at);
    for (const t of more) p.addToQueue(t);
  } catch (e) {
    // Sessiya muddati tugagan bo'lsa — radio to'xtaydi; aloqa uzilishi — birozdan keyin qayta so'raladi.
    if (isWaveSessionGone(e)) useRadio.getState().set({ sessionId: null });
    else gate.miss(at);
  } finally {
    useRadio.getState().set({ fetching: false });
  }
}

export function RadioController() {
  useEffect(() => getPlayerStore().subscribe(() => void topUpRadio()), []);
  return null;
}
