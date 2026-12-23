'use client';

import { useTranslations } from 'next-intl';
import type { TrackSummary } from '@zornavo/shared';
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { useLike } from '@/hooks/use-library';
import { api } from '@/lib/api';
import { resolveShortcut } from '@/lib/keyboard-shortcuts';
import { safeUrl } from '@/lib/utils/safe-url';
import {
  getPlayerStore,
  setPlayerErrorHandler,
  setPlayerSleepHandler,
  usePlayer,
} from '@/stores/player-instance';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';

const PREFS_KEY = 'zn-player-prefs';
/** Statistika uchun minimal tinglash vaqti (spec: 30 s). */
const MIN_LISTEN_SEC = 30;

/** Joriy trek uchun `L` (yoqtirish) yorlig'i: useLike hook'ining toggle funksiyasini ref'ga beradi. */
function LikeHotkey({
  track,
  target,
}: {
  track: TrackSummary;
  target: MutableRefObject<(() => void) | null>;
}) {
  const { toggle } = useLike(track);
  useEffect(() => {
    target.current = toggle;
    return () => {
      target.current = null;
    };
  }, [toggle, target]);
  return null;
}

/**
 * Ko'rinmas boshqaruvchi: Media Session (qulf ekrani, quloqchin tugmalari), klaviatura yorliqlari,
 * tinglash tarixini yozish, sozlamalarni saqlash va ekran o'quvchilar uchun "hozir ijroda" e'loni.
 */
export function PlayerController() {
  const t = useTranslations('player');
  const ts = useTranslations('sleep');
  const [announce, setAnnounce] = useState('');
  const baseTitle = useRef<string>('');
  const likeRef = useRef<(() => void) | null>(null);
  const current = usePlayer((s) => s.queue[s.index]?.track);

  // Xatolar → toast
  useEffect(() => {
    setPlayerErrorHandler(() => toast({ message: t('error'), tone: 'error' }));
    setPlayerSleepHandler(() => toast({ message: ts('stopped') }));
  }, [t, ts]);

  // Sozlamalarni tiklash va saqlash
  useEffect(() => {
    const store = getPlayerStore();
    try {
      const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as {
        volume?: number;
        muted?: boolean;
        shuffle?: boolean;
        repeat?: 'off' | 'all' | 'one';
      };
      if (typeof prefs.volume === 'number') store.getState().setVolume(prefs.volume);
      if (prefs.muted) store.getState().toggleMute();
      if (prefs.repeat) store.setState({ repeat: prefs.repeat });
      if (prefs.shuffle) store.setState({ shuffle: true });
    } catch {
      /* e'tiborsiz */
    }
    return store.subscribe((s, prev) => {
      if (
        s.volume !== prev.volume ||
        s.muted !== prev.muted ||
        s.shuffle !== prev.shuffle ||
        s.repeat !== prev.repeat
      ) {
        localStorage.setItem(
          PREFS_KEY,
          JSON.stringify({
            volume: s.volume,
            muted: s.muted,
            shuffle: s.shuffle,
            repeat: s.repeat,
          }),
        );
      }
    });
  }, []);

  // Trek almashganda: Media Session, sarlavha, e'lon; 30 s dan keyin tarixga yozish
  useEffect(() => {
    const store = getPlayerStore();
    baseTitle.current = document.title;
    let recordedKey: string | null = null;
    let lastKey: string | null = null;

    const ms = 'mediaSession' in navigator ? navigator.mediaSession : null;
    if (ms) {
      const p = () => store.getState();
      const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
        ['play', () => void p().play()],
        ['pause', () => p().pause()],
        ['previoustrack', () => void p().prev()],
        ['nexttrack', () => void p().next()],
        ['seekbackward', (d) => p().seekBy(-(d.seekOffset ?? 10))],
        ['seekforward', (d) => p().seekBy(d.seekOffset ?? 10)],
        ['seekto', (d) => d.seekTime != null && p().seek(d.seekTime)],
        ['stop', () => p().pause()],
      ];
      for (const [action, handler] of handlers) {
        try {
          ms.setActionHandler(action, handler);
        } catch {
          /* qo'llanmaydi */
        }
      }
    }

    const unsub = store.subscribe((s) => {
      const item = s.queue[s.index];
      const track = item?.track;
      if (item && item.key !== lastKey) {
        lastKey = item.key;
        const artist = track!.artists.map((a) => a.name).join(', ');
        setAnnounce(t('announce', { title: track!.title, artist }));
        if (ms) {
          const art = safeUrl(track!.coverUrl);
          const src = art ? new URL(art, location.origin).toString() : null;
          ms.metadata = new MediaMetadata({
            title: track!.title,
            artist,
            album: track!.album?.title ?? '',
            artwork: src ? [96, 256, 512].map((size) => ({ src, sizes: `${size}x${size}` })) : [],
          });
        }
      }
      if (ms) {
        ms.playbackState = s.isPlaying ? 'playing' : track ? 'paused' : 'none';
        if (track && s.duration > 0 && 'setPositionState' in ms) {
          try {
            ms.setPositionState({
              duration: s.duration,
              position: Math.min(s.position, s.duration),
              playbackRate: 1,
            });
          } catch {
            /* e'tiborsiz */
          }
        }
      }
      document.title =
        track && s.isPlaying
          ? `${track.title} • ${track.artists[0]?.name ?? ''} — Zornavo`
          : baseTitle.current;
      if (item && s.position >= MIN_LISTEN_SEC && recordedKey !== item.key) {
        recordedKey = item.key;
        void api.library
          .recordPlay({ trackId: track!.id, source: s.source, listenedSec: Math.floor(s.position) })
          .catch(() => {});
      }
    });
    return () => unsub();
  }, [t]);

  // Klaviatura yorliqlari (matn kiritish maydonlarida ishlamaydi)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ui = useUi.getState();
      const p = getPlayerStore().getState();
      const action = resolveShortcut({
        key: e.key,
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        defaultPrevented: e.defaultPrevented,
        target: e.target,
        hasTrack: p.index >= 0,
      });
      if (!action) return;
      if (action === 'like' && !likeRef.current) return;
      if (action !== 'mute') e.preventDefault();
      switch (action) {
        case 'palette-toggle':
          return ui.setPalette(!ui.paletteOpen);
        case 'toggle-play':
          return void p.togglePlay();
        case 'seek-forward':
          return p.seekBy(5);
        case 'seek-back':
          return p.seekBy(-5);
        case 'next':
          return void p.next();
        case 'prev':
          return void p.prev();
        case 'volume-up':
          return p.setVolume(p.volume + 0.05);
        case 'volume-down':
          return p.setVolume(p.volume - 0.05);
        case 'mute':
          return p.toggleMute();
        case 'like':
          return likeRef.current?.();
        case 'search':
          return ui.setPalette(true);
        case 'help':
          return ui.setShortcuts(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      {current && <LikeHotkey track={current} target={likeRef} />}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announce}
      </div>
    </>
  );
}
