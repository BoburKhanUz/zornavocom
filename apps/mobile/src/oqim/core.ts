import {
  createWaveGate,
  isWaveSessionGone,
  OQIM_DEFAULT_SETTINGS,
  type OqimBatch,
  type OqimFeedback,
  type OqimFeedbackKind,
  type OqimFeedbackResult,
  type OqimFilterGroup,
  type OqimSettings,
  type TrackSummary,
  type WaveSeed,
  type WaveSeedType,
  waveAppend,
} from '@zornavo/shared';
import { create } from 'zustand';

/** Navbat tugashiga yaqin (≤ 3 trek qolganda) keyingi to'plam olinadi — radio bilan bir xil naqsh. */
export const OQIM_LOW_WATER = 3;
export const oqimContextId = (sid: string) => `oqim:${sid}`;

/** Pleyerning oqim uchun kerakli qismi (testda soxta pleyer). */
export interface OqimPlayerState {
  playSource: string | null;
  contextId: string | null;
  index: number;
  position: number;
  lastTransition: string | null;
  queue: { id: string; key: string }[];
}
export interface OqimPlayer {
  getState(): OqimPlayerState;
  /** `seedTitle` — to'lqin urug'i nomi (manba nomi "To'lqin: {nom}"). */
  playQueue(tracks: TrackSummary[], contextId: string, seedTitle?: string): Promise<void>;
  /** Joriy trek to'xtamaydi: undan keyingi navbat oqim treklari bilan almashtiriladi va kontekst oqimga o'tadi. */
  continueWith(tracks: TrackSummary[], contextId: string, seedTitle: string): Promise<void>;
  append(tracks: TrackSummary[]): Promise<void>;
  /** Foydalanuvchi skipi (skip limiti hisoblanadi); false — limit tugagan. */
  skip(): Promise<boolean>;
  removeAt(index: number): Promise<void>;
}
export interface OqimDeps {
  /** Urug' — "To'lqin" (trek/artist/albom), ko'pi bilan bittasi. */
  start(settings: OqimSettings, seed?: { type: WaveSeedType; id: string }): Promise<OqimBatch>;
  next(sid: string): Promise<OqimBatch>;
  feedback(sid: string, body: OqimFeedback): Promise<OqimFeedbackResult>;
  setDislike(trackId: string, on: boolean): Promise<unknown>;
  player: OqimPlayer;
}

interface OqimState {
  sessionId: string | null;
  settings: OqimSettings;
  relaxed: OqimFilterGroup[];
  fetching: boolean;
  starting: boolean;
  /** Joriy sessiya urug' trekdan boshlanganmi ("Shu trekdan to'lqin"). */
  seedTrackId: string | null;
  /** "To'lqin" urug'i — trek/artist/albom (oddiy start — null). */
  seed: WaveSeed | null;
}
export const useOqim = create<OqimState>()(() => ({
  sessionId: null,
  settings: OQIM_DEFAULT_SETTINGS,
  relaxed: [],
  fetching: false,
  starting: false,
  seedTrackId: null,
  seed: null,
}));

export function isOqimState(p: Pick<OqimPlayerState, 'playSource' | 'contextId'>): boolean {
  const sid = useOqim.getState().sessionId;
  return Boolean(sid) && p.playSource === 'oqim' && p.contextId === oqimContextId(sid!);
}

export function createOqim(deps: OqimDeps) {
  let handled: string | null = null;
  const gate = createWaveGate();

  async function start(
    settings: OqimSettings,
  ): Promise<{ count: number; relaxed: OqimFilterGroup[] }> {
    useOqim.setState({ starting: true, settings });
    try {
      const batch = await deps.start(settings);
      useOqim.setState({
        sessionId: batch.sessionId,
        settings: batch.settings,
        relaxed: batch.relaxed,
        seedTrackId: null,
        seed: null,
      });
      if (batch.tracks.length)
        await deps.player.playQueue(batch.tracks, oqimContextId(batch.sessionId));
      return { count: batch.tracks.length, relaxed: batch.relaxed };
    } finally {
      useOqim.setState({ starting: false });
    }
  }

  /**
   * "Shu trekdan to'lqin": oqim urug' trek atrofida. Urug' hozir ijroda bo'lsa — to'xtamaydi, undan keyingi navbat
   * oqim bilan almashtiriladi; aks holda urug' + oqim treklari ijro etiladi. Server urug'ni to'plamga qo'shmaydi.
   */
  async function startFromTrack(
    seed: TrackSummary,
    settings: OqimSettings,
  ): Promise<{ count: number; relaxed: OqimFilterGroup[] }> {
    useOqim.setState({ starting: true, settings });
    try {
      const batch = await deps.start(settings, { type: 'track', id: seed.id });
      const tracks = batch.tracks.filter((t) => t.id !== seed.id);
      useOqim.setState({
        sessionId: batch.sessionId,
        settings: batch.settings,
        relaxed: batch.relaxed,
        seedTrackId: seed.id,
        seed: { type: 'track', id: seed.id, title: seed.title },
      });
      const ctx = oqimContextId(batch.sessionId);
      const p = deps.player.getState();
      if (p.queue[p.index]?.id === seed.id) await deps.player.continueWith(tracks, ctx, seed.title);
      else await deps.player.playQueue([seed, ...tracks], ctx, seed.title);
      return { count: tracks.length, relaxed: batch.relaxed };
    } finally {
      useOqim.setState({ starting: false });
    }
  }

  /** "Artistdan / Albomdan to'lqin": oqim artist yoki albom atrofida (`seedArtistId` / `seedAlbumId`). */
  async function startFromSeed(
    seed: WaveSeed & { type: 'artist' | 'album' },
    settings: OqimSettings,
  ): Promise<{ count: number; relaxed: OqimFilterGroup[] }> {
    useOqim.setState({ starting: true, settings });
    try {
      const batch = await deps.start(settings, { type: seed.type, id: seed.id });
      const s = batch.seed ?? seed;
      useOqim.setState({
        sessionId: batch.sessionId,
        settings: batch.settings,
        relaxed: batch.relaxed,
        seedTrackId: null,
        seed: s,
      });
      if (batch.tracks.length)
        await deps.player.playQueue(batch.tracks, oqimContextId(batch.sessionId), s.title);
      return { count: batch.tracks.length, relaxed: batch.relaxed };
    } finally {
      useOqim.setState({ starting: false });
    }
  }

  async function topUp(): Promise<void> {
    const o = useOqim.getState();
    const p = deps.player.getState();
    if (!o.sessionId || o.fetching || !isOqimState(p)) return;
    if (p.queue.length - p.index - 1 > OQIM_LOW_WATER) return;
    const at = p.queue[p.index]?.key ?? '';
    if (!gate.ready(at)) return;
    const sid = o.sessionId;
    useOqim.setState({ fetching: true });
    try {
      const batch = await deps.next(sid);
      const now = deps.player.getState();
      if (useOqim.getState().sessionId !== sid || !isOqimState(now)) return;
      const more = waveAppend(
        batch.tracks,
        now.queue.slice(Math.max(0, now.index)).map((q) => q.id),
      );
      if (more.length) await deps.player.append(more);
      else gate.miss(at);
      useOqim.setState({ relaxed: batch.relaxed });
    } catch (e) {
      // Sessiya tugagan / huquq yo'q — oqim to'xtaydi; aloqa uzilishi — birozdan keyin qayta so'raladi.
      if (isWaveSessionGone(e)) useOqim.setState({ sessionId: null });
      else gate.miss(at);
    } finally {
      useOqim.setState({ fetching: false });
    }
  }

  const send = (trackId: string, kind: OqimFeedbackKind, positionSec: number) => {
    const sid = useOqim.getState().sessionId;
    if (!sid) return Promise.resolve(null);
    return deps.feedback(sid, {
      trackId,
      kind,
      positionMs: Math.max(0, Math.round(positionSec * 1000)),
    });
  };

  /**
   * Pleyer o'tishi (mobil pleyer indeksni skip tasdiqlangandan keyin o'zgartiradi — rad etilgan skip signal bermaydi):
   * avtomatik — `complete`, qo'lda — `skip` (pozitsiya bilan, server erta skipni aniqlaydi).
   */
  function observe(state: OqimPlayerState, prev: OqimPlayerState): void {
    const a = prev.queue[prev.index];
    const b = state.queue[state.index];
    if (!a || !b || a.key === b.key || !isOqimState(prev)) return;
    if (handled === a.id) {
      handled = null;
      return;
    }
    const kind =
      state.lastTransition === 'auto'
        ? 'complete'
        : state.lastTransition === 'skip'
          ? 'skip'
          : null;
    if (kind) void send(a.id, kind, prev.position).catch(() => undefined);
  }

  /**
   * "Yoqmadi" / "Bu oqimda kamroq" joriy trek uchun: signal + skip. Qaror: skip limitiga hisoblanadi (docs/OQIM.md);
   * limit tugagan bo'lsa trek davom etadi, signal saqlanadi. @returns skip bajarildimi.
   */
  async function rejectCurrent(kind: 'dislike' | 'less_like_this'): Promise<boolean> {
    const p = deps.player.getState();
    const cur = p.queue[p.index];
    if (!cur) return false;
    if (isOqimState(p)) {
      handled = cur.id;
      await send(cur.id, kind, p.position);
    } else if (kind === 'dislike') {
      await deps.setDislike(cur.id, true);
    }
    const ok = await deps.player.skip();
    if (!ok) handled = null;
    return ok;
  }

  /** Track menyusi: istalgan trek uchun doimiy "yoqmadi" (navbatdagi nusxalar olib tashlanadi). */
  async function dislikeTrack(trackId: string): Promise<void> {
    const p = deps.player.getState();
    if (p.queue[p.index]?.id === trackId) {
      await rejectCurrent('dislike');
      return;
    }
    await deps.setDislike(trackId, true);
    const s = deps.player.getState();
    for (let i = s.queue.length - 1; i > s.index; i--)
      if (s.queue[i]!.id === trackId) await deps.player.removeAt(i);
  }

  return { start, startFromTrack, startFromSeed, topUp, observe, rejectCurrent, dislikeTrack };
}
export type OqimController = ReturnType<typeof createOqim>;
