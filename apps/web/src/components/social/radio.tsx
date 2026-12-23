'use client';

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
  fetching: boolean;
  set(p: Partial<Omit<RadioState, 'set'>>): void;
}
export const useRadio = create<RadioState>()((set) => ({
  sessionId: null,
  title: null,
  fetching: false,
  set: (p) => set(p),
}));

export async function startRadio(seedType: 'track' | 'artist', seedId: string): Promise<void> {
  const batch = await api.social.startRadio(seedType, seedId);
  useRadio.getState().set({ sessionId: batch.sessionId, title: batch.seed.title, fetching: false });
  if (batch.tracks.length === 0) return;
  await getPlayerStore().getState().playQueue(batch.tracks, 0, 'radio', radioContextId(batch.sessionId));
}

/** Navbatni kuzatadi; joriy radio sessiyasi ijro etilayotgan bo'lsa va oz qolsa — davomini qo'shadi. */
export async function topUpRadio(): Promise<void> {
  const radio = useRadio.getState();
  const player = getPlayerStore().getState();
  if (!radio.sessionId || radio.fetching) return;
  if (player.source !== 'radio' || player.contextId !== radioContextId(radio.sessionId)) return;
  if (player.queue.length - player.index - 1 > LOW_WATER) return;
  const sid = radio.sessionId;
  radio.set({ fetching: true });
  try {
    const batch = await api.social.radioNext(sid);
    const p = getPlayerStore().getState();
    if (useRadio.getState().sessionId !== sid || p.contextId !== radioContextId(sid)) return;
    const queued = new Set(p.queue.slice(p.index).map((q) => q.track.id));
    for (const t of batch.tracks) if (!queued.has(t.id)) p.addToQueue(t);
  } catch {
    // sessiya muddati tugagan bo'lsa — radio to'xtaydi (navbat odatdagidek tugaydi)
    useRadio.getState().set({ sessionId: null });
  } finally {
    useRadio.getState().set({ fetching: false });
  }
}

export function RadioController() {
  useEffect(() => getPlayerStore().subscribe(() => void topUpRadio()), []);
  return null;
}
