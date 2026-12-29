import {
  autoplayDue,
  autoplaySeed,
  autoplayTracks,
  createWaveGate,
  type OqimBatch,
  type OqimSettings,
  type QueueHandover,
  type TrackSummary,
  type WaveSeedType,
  waveRoute,
  waveSettings,
} from '@zornavo/shared';
import type { PlayContext, PlayerState } from '@/player/store';
import { radioContextId, useRadio, type RadioBatch } from '@/social/radio';
import { oqimContextId, useOqim } from './core';
import type { WaveAccess } from './wave';

/**
 * Avtomatik davom ettirish (Sozlamalar → "Avtomatik davom ettirish"): albom, pleylist, artist yoki bitta trek tugashidan
 * oldin navbat oxiriga shu manbaga o'xshash to'lqin qo'shiladi. Keyin uni oddiy to'lqin mexanizmi to'ldirib boradi.
 * Sof yadro (testlanadi); ulash — autoplayRuntime.ts.
 */
export interface AutoplayDeps {
  enabled(): boolean;
  /** `null` — huquqlar hali yuklanmagan. */
  access(): WaveAccess | null;
  online(): boolean;
  isNetworkError(e: unknown): boolean;
  startOqim(settings: OqimSettings, seed: { type: WaveSeedType; id: string }): Promise<OqimBatch>;
  startRadio(type: WaveSeedType, id: string): Promise<RadioBatch>;
  /** Yuklab olingan qo'shiqlar (hozirgisi boshida emas) va ularning konteksti. */
  offline(currentId: string): { tracks: TrackSummary[]; context: PlayContext };
  label(title: string): string;
  player: {
    getState(): PlayerState;
    append(tracks: TrackSummary[]): Promise<void>;
    removeAt(index: number): Promise<void>;
    setHandover(h: QueueHandover<PlayContext> | null): void;
  };
}

export function createAutoplay(deps: AutoplayDeps) {
  const gate = createWaveGate();
  let busy = false;

  const due = (s: PlayerState) =>
    autoplayDue({ ...s, playing: s.status === 'playing' }) &&
    !s.queue[s.index]!.ad &&
    // Internetsiz aralash ijro o'zi aylanadi (offline.ts).
    s.source !== deps.offline('').context.source;

  async function online(cur: TrackSummary, s: PlayerState, access: WaveAccess) {
    const seed = autoplaySeed(s.playSource, s.contextId, cur.id);
    if (waveRoute(access) === 'oqim') {
      const b = await deps.startOqim(
        waveSettings(access.canTune, useOqim.getState().settings),
        seed,
      );
      const title = b.seed?.title ?? (seed.type === 'track' ? cur.title : (s.source ?? cur.title));
      return {
        tracks: b.tracks,
        context: {
          source: deps.label(title),
          playSource: 'oqim' as const,
          contextId: oqimContextId(b.sessionId),
        },
        commit: () =>
          useOqim.setState({
            sessionId: b.sessionId,
            settings: b.settings,
            relaxed: b.relaxed,
            seedTrackId: seed.type === 'track' ? seed.id : null,
            seed: { ...seed, title },
          }),
      };
    }
    const b = await deps.startRadio(seed.type, seed.id);
    const source = deps.label(b.seed.title);
    return {
      tracks: b.tracks,
      context: { source, playSource: 'radio' as const, contextId: radioContextId(b.sessionId) },
      commit: () =>
        useRadio.setState({
          sessionId: b.sessionId,
          source,
          fetching: false,
          seed: { ...seed, title: b.seed.title },
        }),
    };
  }

  const offline = (currentId: string) => ({ ...deps.offline(currentId), commit: () => undefined });

  /** Foydalanuvchi takrorlashni yoqdi yoki sozlamani o'chirdi — hali boshlanmagan davom olib tashlanadi. */
  async function cancel(s: PlayerState): Promise<void> {
    const keys = s.handover!.keys;
    deps.player.setHandover(null);
    for (let i = s.queue.length - 1; i > s.index; i--)
      if (keys.includes(s.queue[i]!.key)) await deps.player.removeAt(i);
  }

  /** Pleyer holati o'zgarganda chaqiriladi. */
  async function check(): Promise<void> {
    const s = deps.player.getState();
    if (busy) return;
    if (s.handover) {
      if (deps.enabled() && s.repeat === 'off') return;
      busy = true;
      try {
        await cancel(s);
      } finally {
        busy = false;
      }
      return;
    }
    if (!deps.enabled() || !due(s)) return;
    const access = deps.access();
    const cur = s.queue[s.index]!;
    if (!access || waveRoute(access) === 'login' || !gate.ready(cur.key)) return;
    busy = true;
    try {
      const next = deps.online()
        ? await online(cur, s, access).catch((e: unknown) => {
            if (deps.isNetworkError(e)) return offline(cur.id);
            throw e;
          })
        : offline(cur.id);
      const tracks = autoplayTracks(
        next.tracks,
        s.queue.map((q) => q.id),
        cur.id,
      );
      // Bu orada boshqa navbat tanlangan yoki sozlama o'zgargan bo'lishi mumkin.
      const now = deps.player.getState();
      if (!deps.enabled() || now.queue[now.index]?.key !== cur.key || !autoplayStill(now)) return;
      if (!tracks.length) return gate.miss(cur.key);
      next.commit();
      const from = now.queue.length;
      await deps.player.append(tracks);
      const keys = deps.player
        .getState()
        .queue.slice(from)
        .map((q) => q.key);
      if (keys.length) deps.player.setHandover({ keys, context: next.context });
      else gate.miss(cur.key);
    } catch {
      gate.miss(cur.key);
    } finally {
      busy = false;
    }
  }

  return { check };
}

/** So'rov kelguncha navbat hali ham shu trekda tugaydimi. */
const autoplayStill = (s: PlayerState) =>
  s.index === s.queue.length - 1 && s.repeat === 'off' && !s.handover;
