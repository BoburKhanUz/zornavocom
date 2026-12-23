import type { TrackSummary } from '@zornavo/shared';
import { create } from 'zustand';

/** Radio: navbat tugashiga yaqin (≤ LOW_WATER trek qolganda) keyingi to'plam avtomatik olinadi — cheksiz navbat. */
export const RADIO_LOW_WATER = 3;

export interface RadioBatch {
  sessionId: string;
  seed: { title: string };
  tracks: TrackSummary[];
}

/** Pleyerning radio uchun kerakli qismi (testda soxta pleyer beriladi). */
export interface RadioPlayer {
  getState(): { source: string | null; index: number; queue: { id: string }[] };
  playQueue(tracks: TrackSummary[], source: string): Promise<void>;
  append(tracks: TrackSummary[]): Promise<void>;
}

export interface RadioDeps {
  start(seedType: 'track' | 'artist', seedId: string): Promise<RadioBatch>;
  next(sessionId: string): Promise<RadioBatch>;
  player: RadioPlayer;
  label(title: string): string;
}

interface RadioState {
  sessionId: string | null;
  source: string | null;
  fetching: boolean;
}
export const useRadio = create<RadioState>()(() => ({ sessionId: null, source: null, fetching: false }));

export function createRadio(deps: RadioDeps) {
  /** Radio boshlaydi; muvaffaqiyatda urug' nomini, bo'sh to'plamda `null` qaytaradi. */
  async function start(seedType: 'track' | 'artist', seedId: string): Promise<string | null> {
    const batch = await deps.start(seedType, seedId);
    const source = deps.label(batch.seed.title);
    useRadio.setState({ sessionId: batch.sessionId, source, fetching: false });
    if (batch.tracks.length === 0) return null;
    await deps.player.playQueue(batch.tracks, source);
    return batch.seed.title;
  }

  /** Joriy radio ijro etilayotgan bo'lsa va navbatda oz qolsa — davomini (takrorlarsiz) qo'shadi. */
  async function topUp(): Promise<void> {
    const radio = useRadio.getState();
    const p = deps.player.getState();
    if (!radio.sessionId || radio.fetching || !radio.source || p.source !== radio.source) return;
    if (p.queue.length - p.index - 1 > RADIO_LOW_WATER) return;
    const sid = radio.sessionId;
    useRadio.setState({ fetching: true });
    try {
      const batch = await deps.next(sid);
      const now = deps.player.getState();
      if (useRadio.getState().sessionId !== sid || now.source !== radio.source) return;
      const queued = new Set(now.queue.slice(Math.max(0, now.index)).map((q) => q.id));
      const fresh = batch.tracks.filter((t) => !queued.has(t.id));
      if (fresh.length > 0) await deps.player.append(fresh);
    } catch {
      // Sessiya muddati tugagan bo'lsa — radio to'xtaydi, navbat odatdagidek tugaydi.
      useRadio.setState({ sessionId: null });
    } finally {
      useRadio.setState({ fetching: false });
    }
  }

  return { start, topUp };
}
