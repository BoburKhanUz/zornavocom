'use client';

import {
  autoplayDue,
  autoplaySeed,
  autoplayTracks,
  createWaveGate,
  waveRoute,
  waveSettings,
} from '@zornavo/shared';
import { useEffect, useRef } from 'react';
import { radioContextId, useRadio } from '@/components/social/radio';
import { api } from '@/lib/api';
import type { PlayerState } from '@/stores/player';
import { getPlayerStore } from '@/stores/player-instance';
import { useSettings } from '@/stores/settings';
import { oqimContextId, useOqim } from './oqim-store';
import { useWaveAccess, type WaveAccess } from './wave';

/**
 * Avtomatik davom ettirish (Sozlamalar → Audio): albom, pleylist, artist yoki bitta trek tugashidan oldin navbat oxiriga
 * o'xshash to'lqin qo'shiladi; keyin uni oddiy to'lqin mexanizmi to'ldirib boradi. Mobil bilan bir xil
 * (`apps/mobile/src/oqim/autoplay.ts`).
 */
async function fetchNext(s: PlayerState, access: WaveAccess) {
  const cur = s.queue[s.index]!.track;
  const seed = autoplaySeed(s.source, s.contextId, cur.id);
  if (waveRoute(access) === 'oqim') {
    const b = await api.oqim.start(waveSettings(access.canTune, useOqim.getState().settings), seed);
    const title = b.seed?.title ?? (seed.type === 'album' ? cur.album?.title : null) ?? cur.title;
    return {
      tracks: b.tracks,
      context: { source: 'oqim' as const, contextId: oqimContextId(b.sessionId) },
      commit: () =>
        useOqim.getState().set({
          sessionId: b.sessionId,
          settings: b.settings,
          relaxed: b.relaxed,
          seed: { ...seed, title },
        }),
    };
  }
  const b = await api.social.startRadio(seed.type, seed.id);
  return {
    tracks: b.tracks,
    context: { source: 'radio' as const, contextId: radioContextId(b.sessionId) },
    commit: () =>
      useRadio
        .getState()
        .set({ sessionId: b.sessionId, title: b.seed.title, seed: b.seed, fetching: false }),
  };
}

export function createAutoplay(access: () => WaveAccess | null) {
  const gate = createWaveGate();
  let busy = false;
  const enabled = () => useSettings.getState().autoplay;

  return async function check(): Promise<void> {
    const store = getPlayerStore();
    const s = store.getState();
    if (busy) return;
    if (s.handover) {
      // Takrorlash yoqildi yoki sozlama o'chirildi — hali boshlanmagan davom olib tashlanadi.
      if (enabled() && s.repeat === 'off') return;
      busy = true;
      const { keys } = s.handover;
      s.setHandover(null);
      for (let i = s.queue.length - 1; i > s.index; i--)
        if (keys.includes(s.queue[i]!.key)) store.getState().removeAt(i);
      busy = false;
      return;
    }
    if (!enabled() || !autoplayDue({ ...s, playing: s.isPlaying, playSource: s.source })) return;
    const rights = access();
    const { key } = s.queue[s.index]!;
    if (!rights || waveRoute(rights) === 'login' || !gate.ready(key)) return;
    busy = true;
    try {
      const next = await fetchNext(s, rights);
      const hide = useSettings.getState().hideExplicit;
      const tracks = autoplayTracks(
        next.tracks,
        s.queue.map((q) => q.track.id),
        s.queue[s.index]!.track.id,
      ).filter((t) => !hide || !t.explicit);
      // Bu orada boshqa navbat tanlangan yoki sozlama o'zgargan bo'lishi mumkin.
      const now = store.getState();
      if (
        !enabled() ||
        now.queue[now.index]?.key !== key ||
        now.index !== now.queue.length - 1 ||
        now.repeat !== 'off'
      )
        return;
      if (!tracks.length) return gate.miss(key);
      next.commit();
      for (const t of tracks) store.getState().addToQueue(t);
      const keys = store
        .getState()
        .queue.slice(now.queue.length)
        .map((q) => q.key);
      store.getState().setHandover({ keys, context: next.context });
    } catch {
      gate.miss(key);
    } finally {
      busy = false;
    }
  };
}

/** Ilova qobig'ida bir marta: navbat tugayotganda o'xshash qo'shiqlar bilan davom ettiradi. */
export function AutoplayController() {
  const { loading, ...rights } = useWaveAccess();
  const access = useRef<WaveAccess | null>(null);
  useEffect(() => {
    access.current = loading ? null : rights;
  });
  useEffect(() => {
    const check = createAutoplay(() => access.current);
    const run = () => void check();
    const offPlayer = getPlayerStore().subscribe(run);
    const offSettings = useSettings.subscribe(run);
    return () => {
      offPlayer();
      offSettings();
    };
  }, []);
  return null;
}
