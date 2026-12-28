import {
  createWaveGate,
  isWaveSessionGone,
  waveAppend,
  type RadioSeedType,
  type TrackSummary,
} from '@zornavo/shared';
import { create } from 'zustand';

/** Radio: navbat tugashiga yaqin (≤ LOW_WATER trek qolganda) keyingi to'plam avtomatik olinadi — cheksiz navbat. */
export const RADIO_LOW_WATER = 3;

export interface RadioBatch {
  sessionId: string;
  seed: { type?: RadioSeedType; id?: string; title: string };
  tracks: TrackSummary[];
}

/** Pleyerning radio uchun kerakli qismi (testda soxta pleyer beriladi). */
export interface RadioPlayer {
  getState(): { source: string | null; index: number; queue: { id: string }[] };
  playQueue(tracks: TrackSummary[], source: string, contextId: string): Promise<void>;
  append(tracks: TrackSummary[]): Promise<void>;
  /** Joriy trek to'xtamaydi: keyingi navbat radio treklari bilan almashtiriladi (urug' trek ijroda bo'lsa). */
  continueWith?(tracks: TrackSummary[], source: string, contextId: string): Promise<void>;
}

export interface RadioDeps {
  start(seedType: RadioSeedType, seedId: string): Promise<RadioBatch>;
  next(sessionId: string): Promise<RadioBatch>;
  player: RadioPlayer;
  label(title: string): string;
}

interface RadioState {
  sessionId: string | null;
  source: string | null;
  fetching: boolean;
  /** Urug' — bepul "To'lqin" (trek/artist/albom). */
  seed: { type: RadioSeedType; id: string; title: string } | null;
}
export const useRadio = create<RadioState>()(() => ({
  sessionId: null,
  source: null,
  fetching: false,
  seed: null,
}));
export const radioContextId = (sid: string) => `radio:${sid}`;

export function createRadio(deps: RadioDeps) {
  const gate = createWaveGate();
  /** Radio boshlaydi; muvaffaqiyatda urug' nomini, bo'sh to'plamda `null` qaytaradi. */
  async function start(seedType: RadioSeedType, seedId: string): Promise<string | null> {
    const batch = await deps.start(seedType, seedId);
    const source = deps.label(batch.seed.title);
    useRadio.setState({
      sessionId: batch.sessionId,
      source,
      fetching: false,
      seed: { type: seedType, id: seedId, title: batch.seed.title },
    });
    if (batch.tracks.length === 0) return null;
    const ctx = radioContextId(batch.sessionId);
    const p = deps.player.getState();
    if (seedType === 'track' && p.queue[p.index]?.id === seedId && deps.player.continueWith) {
      await deps.player.continueWith(
        batch.tracks.filter((t) => t.id !== seedId),
        source,
        ctx,
      );
    } else {
      await deps.player.playQueue(batch.tracks, source, ctx);
    }
    return batch.seed.title;
  }

  /** Joriy radio ijro etilayotgan bo'lsa va navbatda oz qolsa — davomini (takrorlarsiz) qo'shadi. */
  async function topUp(): Promise<void> {
    const radio = useRadio.getState();
    const p = deps.player.getState();
    if (!radio.sessionId || radio.fetching || !radio.source || p.source !== radio.source) return;
    if (p.queue.length - p.index - 1 > RADIO_LOW_WATER) return;
    // Shu o'rin: sessiya + indeks (kichik katalogda bir trek navbatda takrorlanishi mumkin).
    const at = `${radio.sessionId}:${p.index}`;
    if (!gate.ready(at)) return;
    const sid = radio.sessionId;
    useRadio.setState({ fetching: true });
    try {
      const batch = await deps.next(sid);
      const now = deps.player.getState();
      if (useRadio.getState().sessionId !== sid || now.source !== radio.source) return;
      const more = waveAppend(
        batch.tracks,
        now.queue.slice(Math.max(0, now.index)).map((q) => q.id),
      );
      if (more.length) await deps.player.append(more);
      else gate.miss(at);
    } catch (e) {
      // Sessiya muddati tugagan bo'lsa — radio to'xtaydi; aloqa uzilishi — birozdan keyin qayta so'raladi.
      if (isWaveSessionGone(e)) useRadio.setState({ sessionId: null });
      else gate.miss(at);
    } finally {
      useRadio.setState({ fetching: false });
    }
  }

  return { start, topUp };
}
