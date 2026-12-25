import { normalizationVolume } from './loudness';
import type { EngineEvent, EngineTrack, PlayerEngine, RepeatMode } from './types';

/**
 * Web dvigateli (faqat dizayn ko'rigi va kelajakdagi PWA uchun): HTMLAudioElement + Media Session.
 * Native ilovada react-native-track-player ishlatiladi.
 */
export function createWebEngine(): PlayerEngine {
  const listeners = new Set<(e: EngineEvent) => void>();
  const emit = (e: EngineEvent) => listeners.forEach((l) => l(e));
  let queue: EngineTrack[] = [];
  let index = -1;
  let repeat: RepeatMode = 'off';
  let audio: HTMLAudioElement | null = null;
  let normalize = true;

  function el(): HTMLAudioElement {
    if (audio) return audio;
    audio = new Audio();
    audio.preload = 'auto';
    audio.addEventListener('playing', () => emit({ type: 'state', state: 'playing' }));
    audio.addEventListener('pause', () => emit({ type: 'state', state: 'paused' }));
    audio.addEventListener('waiting', () => emit({ type: 'state', state: 'loading' }));
    audio.addEventListener('error', () => emit({ type: 'error', message: 'Audio load error' }));
    audio.addEventListener('timeupdate', () => {
      const a = audio!;
      const buffered = a.buffered.length ? a.buffered.end(a.buffered.length - 1) : 0;
      emit({
        type: 'progress',
        position: a.currentTime,
        duration: Number.isFinite(a.duration) ? a.duration : 0,
        buffered,
      });
    });
    audio.addEventListener('ended', () => {
      if (repeat === 'one') {
        audio!.currentTime = 0;
        void audio!.play();
      } else if (index + 1 < queue.length) {
        load(index + 1, true);
      } else if (repeat === 'all' && queue.length) {
        load(0, true);
      } else {
        emit({ type: 'queueEnded' });
      }
    });
    return audio;
  }

  function load(i: number, autoplay: boolean) {
    const t = queue[i];
    if (!t) return;
    index = i;
    const a = el();
    a.src = t.url;
    a.volume = normalizationVolume(t.gainDb, normalize);
    emit({ type: 'trackChanged', index: i });
    emit({ type: 'state', state: 'loading' });
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist });
    }
    if (autoplay) a.play().catch(() => emit({ type: 'state', state: 'paused' }));
  }

  return {
    async setup() {
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        navigator.mediaSession.setActionHandler('play', () =>
          emit({ type: 'remote', action: 'play' }),
        );
        navigator.mediaSession.setActionHandler('pause', () =>
          emit({ type: 'remote', action: 'pause' }),
        );
        navigator.mediaSession.setActionHandler('nexttrack', () =>
          emit({ type: 'remote', action: 'next' }),
        );
        navigator.mediaSession.setActionHandler('previoustrack', () =>
          emit({ type: 'remote', action: 'previous' }),
        );
      }
    },
    async setRemoteControls(c) {
      // Reklama vaqtida klaviatura/qulf ekranidagi "keyingi"/"oldingi" tugmalari yashiriladi (null — handler yo'q).
      if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
      navigator.mediaSession.setActionHandler(
        'nexttrack',
        c.next ? () => emit({ type: 'remote', action: 'next' }) : null,
      );
      navigator.mediaSession.setActionHandler(
        'previoustrack',
        c.previous ? () => emit({ type: 'remote', action: 'previous' }) : null,
      );
    },
    async setQueue(tracks, startIndex, autoplay) {
      queue = [...tracks];
      load(startIndex, autoplay);
    },
    async rebuildAround(before, after) {
      const current = queue[index];
      if (!current) return;
      queue = [...before, current, ...after];
      index = before.length;
    },
    async add(tracks, insertBeforeIndex) {
      if (insertBeforeIndex === undefined) queue.push(...tracks);
      else {
        queue.splice(insertBeforeIndex, 0, ...tracks);
        if (insertBeforeIndex <= index) index += tracks.length;
      }
    },
    async remove(i) {
      queue.splice(i, 1);
      if (i < index) index -= 1;
    },
    async replace(i, track) {
      if (i < 0 || i >= queue.length) return;
      queue[i] = track;
      if (i === index) load(i, !el().paused);
    },
    async move(from, to) {
      const current = queue[index];
      const [t] = queue.splice(from, 1);
      queue.splice(to, 0, t!);
      index = current ? queue.indexOf(current) : index;
    },
    async skipTo(i) {
      load(i, !el().paused);
    },
    async play() {
      await el()
        .play()
        .catch(() => undefined);
    },
    async pause() {
      el().pause();
    },
    async seekTo(s) {
      el().currentTime = s;
    },
    async setRepeat(mode) {
      repeat = mode;
    },
    async setNormalize(enabled) {
      normalize = enabled;
      if (audio && queue[index])
        audio.volume = normalizationVolume(queue[index]!.gainDb, normalize);
    },
    async reset() {
      queue = [];
      index = -1;
      if (audio) {
        audio.pause();
        audio.removeAttribute('src');
      }
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export const createEngine = createWebEngine;
