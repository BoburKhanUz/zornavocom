'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { safeUrl } from '@/lib/utils/safe-url';
import { getPlayerStore, setPlayerErrorHandler } from '@/stores/player-instance';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';

const PREFS_KEY = 'zn-player-prefs';
/** Statistika uchun minimal tinglash vaqti (spec: 30 s). */
const MIN_LISTEN_SEC = 30;

const isTypingTarget = (el: EventTarget | null) => {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT')
    return !['range', 'checkbox', 'radio', 'button'].includes((el as HTMLInputElement).type);
  return false;
};

/**
 * Ko'rinmas boshqaruvchi: Media Session (qulf ekrani, quloqchin tugmalari), klaviatura yorliqlari,
 * tinglash tarixini yozish, sozlamalarni saqlash va ekran o'quvchilar uchun "hozir ijroda" e'loni.
 */
export function PlayerController() {
  const t = useTranslations('player');
  const [announce, setAnnounce] = useState('');
  const baseTitle = useRef<string>('');

  // Xatolar → toast
  useEffect(() => {
    setPlayerErrorHandler(() => toast({ message: t('error'), tone: 'error' }));
  }, [t]);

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
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ui.setPalette(!ui.paletteOpen);
        return;
      }
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return;
      if (isTypingTarget(e.target)) return;
      const target = e.target as HTMLElement;
      // Tugma/havola fokusda bo'lsa Space uning o'zini bosadi
      if (
        e.key === ' ' &&
        target.closest(
          'button, a, [role="listitem"], [role="tab"], [role="menuitem"], [role="slider"], input',
        )
      )
        return;
      if (
        target.closest('[role="menu"], [role="dialog"]:not([data-player-dialog])') &&
        e.key !== ' '
      )
        return;
      // range inputda strelkalar slayderning o'ziga tegishli
      if (
        target instanceof HTMLInputElement &&
        target.type === 'range' &&
        e.key.startsWith('Arrow')
      )
        return;
      if (
        target.closest('[role="list"], [role="tablist"]') &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight')
      )
        return;
      const p = getPlayerStore().getState();
      switch (e.key) {
        case ' ':
        case 'k':
          e.preventDefault();
          void p.togglePlay();
          break;
        case 'ArrowRight':
          e.preventDefault();
          if (e.shiftKey) void p.next();
          else p.seekBy(5);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          if (e.shiftKey) void p.prev();
          else p.seekBy(-5);
          break;
        case 'ArrowUp':
          // oddiy strelka sahifani aylantiradi; ovoz — Shift bilan
          if (!e.shiftKey) return;
          e.preventDefault();
          p.setVolume(p.volume + 0.05);
          break;
        case 'ArrowDown':
          if (!e.shiftKey) return;
          e.preventDefault();
          p.setVolume(p.volume - 0.05);
          break;
        case 'm':
          p.toggleMute();
          break;
        case '/':
          e.preventDefault();
          ui.setPalette(true);
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {announce}
    </div>
  );
}
