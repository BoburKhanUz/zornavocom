import TrackPlayer, {
  AppKilledPlaybackBehavior,
  Capability,
  Event,
  RepeatMode as RntpRepeat,
  State,
  type Track,
} from 'react-native-track-player';
import { logger } from '@/lib/logger';
import { normalizationVolume } from './loudness';
import type { EngineEvent, EngineTrack, PlaybackStatus, PlayerEngine, RemoteControls, RepeatMode } from './types';

const toRntp = (t: EngineTrack): Track => ({
  id: t.id,
  url: t.url,
  title: t.title,
  artist: t.artist,
  artwork: t.artwork,
  duration: t.duration,
  gainDb: t.gainDb ?? null,
});

function mapState(state: State | undefined): PlaybackStatus {
  switch (state) {
    case State.Playing:
      return 'playing';
    case State.Paused:
    case State.Ready:
    case State.Stopped:
      return 'paused';
    case State.Loading:
    case State.Buffering:
      return 'loading';
    case State.Ended:
      return 'ended';
    case State.Error:
      return 'error';
    default:
      return 'idle';
  }
}

/**
 * Lock screen / bildirishnoma / Bluetooth uchun RNTP sozlamalari. Reklama vaqtida "keyingi" (o'tkazish mumkin
 * bo'lgunicha), "oldingi" va surish capability'lari olib tashlanadi — tugmalar ko'rinmaydi va hodisa kelmaydi.
 */
export function rntpOptionsFor(c: RemoteControls) {
  const optional = [
    ...(c.next ? [Capability.SkipToNext] : []),
    ...(c.previous ? [Capability.SkipToPrevious] : []),
    ...(c.seek ? [Capability.SeekTo] : []),
  ];
  return {
    android: { appKilledPlaybackBehavior: AppKilledPlaybackBehavior.StopPlaybackAndRemoveNotification },
    capabilities: [Capability.Play, Capability.Pause, ...optional, Capability.Stop],
    compactCapabilities: [Capability.Play, Capability.Pause, ...(c.next ? [Capability.SkipToNext] : [])],
    progressUpdateEventInterval: 1,
  };
}

const REPEAT: Record<RepeatMode, RntpRepeat> = {
  off: RntpRepeat.Off,
  all: RntpRepeat.Queue,
  one: RntpRepeat.Track,
};

/**
 * react-native-track-player dvigateli: fonda ijro, lock screen, Bluetooth/quloqchin tugmalari.
 * Remote hodisalar (lock screen) playback service orqali store'ga yo'naltiriladi (service.native.ts).
 */
export function createNativeEngine(): PlayerEngine {
  let ready: Promise<void> | null = null;
  const listeners = new Set<(e: EngineEvent) => void>();
  const emit = (e: EngineEvent) => listeners.forEach((l) => l(e));
  let normalize = true;
  let controls: RemoteControls = { next: true, previous: true, seek: true };
  /** Har trek almashganda — uning `gainDb` bo'yicha balandlik (faqat pasaytirish, RNTP volume ≤ 1). */
  const applyGain = (track: Track | undefined) =>
    TrackPlayer.setVolume(normalizationVolume(track?.gainDb as number | null | undefined, normalize)).catch((e) =>
      logger.debug('setVolume', e),
    );

  async function doSetup() {
    try {
      await TrackPlayer.setupPlayer({ autoHandleInterruptions: true });
    } catch (e) {
      // Fast refresh yoki service qayta ishga tushganda "already initialized" — normal holat.
      logger.debug('setupPlayer', e);
    }
    await TrackPlayer.updateOptions(rntpOptionsFor(controls));
    TrackPlayer.addEventListener(Event.PlaybackState, ({ state }) => emit({ type: 'state', state: mapState(state) }));
    TrackPlayer.addEventListener(Event.PlaybackActiveTrackChanged, ({ index, track }) => {
      void applyGain(track);
      if (typeof index === 'number') emit({ type: 'trackChanged', index });
    });
    TrackPlayer.addEventListener(Event.PlaybackProgressUpdated, ({ position, duration, buffered }) =>
      emit({ type: 'progress', position, duration, buffered }),
    );
    TrackPlayer.addEventListener(Event.PlaybackQueueEnded, () => emit({ type: 'queueEnded' }));
    TrackPlayer.addEventListener(Event.PlaybackError, ({ message }) => emit({ type: 'error', message }));
  }

  const ensure = () => (ready ??= doSetup());

  return {
    setup: ensure,
    async setQueue(tracks, startIndex, autoplay) {
      await ensure();
      await TrackPlayer.setQueue(tracks.map(toRntp));
      if (startIndex > 0) await TrackPlayer.skip(startIndex);
      if (autoplay) await TrackPlayer.play();
    },
    async rebuildAround(before, after) {
      await ensure();
      const current = (await TrackPlayer.getActiveTrackIndex()) ?? 0;
      await TrackPlayer.removeUpcomingTracks();
      if (current > 0) await TrackPlayer.remove(Array.from({ length: current }, (_, i) => i));
      if (before.length) await TrackPlayer.add(before.map(toRntp), 0);
      if (after.length) await TrackPlayer.add(after.map(toRntp));
    },
    async add(tracks, insertBeforeIndex) {
      await ensure();
      await TrackPlayer.add(tracks.map(toRntp), insertBeforeIndex);
    },
    async remove(index) {
      await TrackPlayer.remove(index);
    },
    async replace(index, track) {
      await ensure();
      const active = await TrackPlayer.getActiveTrackIndex();
      if (active === index) {
        await TrackPlayer.load(toRntp(track));
        return;
      }
      const length = (await TrackPlayer.getQueue()).length;
      if (index < 0 || index >= length) return;
      await TrackPlayer.remove(index);
      if (index >= length - 1) await TrackPlayer.add(toRntp(track));
      else await TrackPlayer.add(toRntp(track), index);
    },
    async move(from, to) {
      await TrackPlayer.move(from, to);
    },
    async skipTo(index) {
      await TrackPlayer.skip(index);
    },
    play: () => TrackPlayer.play(),
    pause: () => TrackPlayer.pause(),
    seekTo: (s) => TrackPlayer.seekTo(s),
    async setRepeat(mode) {
      await ensure();
      await TrackPlayer.setRepeatMode(REPEAT[mode]);
    },
    async setRemoteControls(c) {
      if (c.next === controls.next && c.previous === controls.previous && c.seek === controls.seek) return;
      controls = c;
      if (ready) await TrackPlayer.updateOptions(rntpOptionsFor(c));
    },
    async setNormalize(enabled) {
      normalize = enabled;
      if (ready) await applyGain(await TrackPlayer.getActiveTrack());
    },
    async reset() {
      if (ready) await TrackPlayer.reset();
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export const createEngine = createNativeEngine;
