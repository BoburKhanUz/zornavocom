'use client';

import type { VideoPlayback, VideoSummary } from '@zornavo/shared';
import type Hls from 'hls.js';
import { AlertCircle, Loader2, Play } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { useIsAuthed } from '@/hooks/use-library';
import { api, isApiError } from '@/lib/api';
import { createViewTracker, viewThresholdSec } from '@/lib/media/media';
import { safeUrl } from '@/lib/utils/safe-url';
import { getPlayerStore } from '@/stores/player-instance';
import { useUi } from '@/stores/ui';
import { VideoThumb } from './video-card';

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; playback: VideoPlayback }
  | { kind: 'error'; code: 'notReady' | 'error' };

/**
 * Klip pleyeri. Bosilmaguncha faqat muqova (tarmoq so'rovi yo'q). Bosilganda `GET /videos/:id/play`:
 * HLS — `<video>` + hls.js (Safari'da native), YouTube — youtube-nocookie iframe (sandbox).
 * Ko'rish `min(30 s, davomiylik/2)` dan keyin bir marta `POST /videos/:id/views` ga yuboriladi.
 * Musiqa pleyeri ijro etayotgan bo'lsa — to'xtatiladi.
 */
export function VideoPlayer({
  video,
  autoStart = false,
}: {
  video: VideoSummary;
  autoStart?: boolean;
}) {
  const t = useTranslations('video');
  const authed = useIsAuthed();
  const [state, setState] = useState<State>({ kind: 'idle' });
  const videoRef = useRef<HTMLVideoElement>(null);

  const start = async () => {
    if (!authed) {
      useUi.getState().openLogin('play');
      return;
    }
    setState({ kind: 'loading' });
    getPlayerStore().getState().pause();
    try {
      setState({ kind: 'ready', playback: await api.videos.play(video.id) });
    } catch (e) {
      setState({
        kind: 'error',
        code: isApiError(e) && e.code === 'VIDEO_NOT_READY' ? 'notReady' : 'error',
      });
    }
  };

  useEffect(() => {
    if (autoStart && authed) void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- faqat birinchi ochilishda
  }, [autoStart, authed, video.id]);

  // HLS ulash + ko'rish hisobi
  const playback = state.kind === 'ready' ? state.playback : null;
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !playback || playback.kind !== 'hls') return;
    let hls: Hls | null = null;
    let cancelled = false;
    const fail = () => !cancelled && setState({ kind: 'error', code: 'error' });
    void (async () => {
      if (el.canPlayType('application/vnd.apple.mpegurl')) {
        el.src = playback.url;
      } else {
        const { default: HlsCtor } = await import('hls.js');
        if (cancelled) return;
        if (!HlsCtor.isSupported()) return fail();
        hls = new HlsCtor({
          enableWorker: true,
          capLevelToPlayerSize: true,
          xhrSetup: (x) => void (x.withCredentials = false),
        });
        hls.on(HlsCtor.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) hls?.recoverMediaError();
          else fail();
        });
        hls.loadSource(playback.url);
        hls.attachMedia(el);
      }
      el.play().catch(() => undefined);
    })();
    const tracker = createViewTracker(viewThresholdSec(video.durationSec), (sec) => {
      void api.videos.reportView(video.id, sec).catch(() => undefined);
    });
    const onTime = () => tracker.tick(el.currentTime);
    const onBreak = () => tracker.reset();
    // Fon ijrosi faqat Premium: boshqa varaqqa o'tilsa bepul foydalanuvchida pauza.
    const onVisibility = () => {
      if (document.hidden && !playback.backgroundPlay) el.pause();
    };
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('pause', onBreak);
    el.addEventListener('seeking', onBreak);
    el.addEventListener('error', fail);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('pause', onBreak);
      el.removeEventListener('seeking', onBreak);
      el.removeEventListener('error', fail);
      document.removeEventListener('visibilitychange', onVisibility);
      hls?.destroy();
    };
  }, [playback, video.id, video.durationSec]);

  // YouTube: iframe ichidagi vaqtni o'qib bo'lmaydi — ochiq turgan vaqt bo'yicha (taxminiy) hisob.
  useEffect(() => {
    if (!playback || playback.kind !== 'youtube') return;
    const threshold = viewThresholdSec(video.durationSec);
    const timer = setTimeout(
      () => void api.videos.reportView(video.id, threshold).catch(() => undefined),
      threshold * 1000,
    );
    return () => clearTimeout(timer);
  }, [playback, video.id, video.durationSec]);

  const embed = playback?.kind === 'youtube' ? safeUrl(playback.embedUrl) : null;
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-pop">
      {playback?.kind === 'hls' && (
        <video
          ref={videoRef}
          controls
          playsInline
          preload="metadata"
          poster={safeUrl(video.thumbnailUrl) ?? undefined}
          aria-label={t('playerTitle', { title: video.title })}
          className="size-full bg-black"
        />
      )}
      {embed && (
        <iframe
          src={`${embed}?autoplay=1&rel=0&modestbranding=1`}
          title={t('playerTitle', { title: video.title })}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
          className="size-full border-0"
        />
      )}
      {!playback && (
        <button
          type="button"
          onClick={() => void start()}
          disabled={state.kind === 'loading'}
          // Nom ko'rinadigan matnni ham o'z ichiga oladi (WCAG 2.5.3): mehmon uchun "kirib tomosha qiling".
          aria-label={authed ? t('play', { title: video.title }) : `${t('play', { title: video.title })}. ${t('loginToWatch')}`}
          className="group absolute inset-0 block"
        >
          <VideoThumb url={video.thumbnailUrl} priority className="size-full rounded-none" />
          <span className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-accent text-on-accent shadow-glow transition-transform group-hover:scale-105 md:size-20">
              {state.kind === 'loading' ? (
                <Loader2 className="size-8 animate-spin" aria-hidden />
              ) : (
                <Play className="ml-1 size-8 fill-current md:size-10" aria-hidden />
              )}
            </span>
          </span>
          {!authed && (
            <span className="absolute inset-x-0 bottom-4 text-center text-sm font-semibold text-white/90">
              {t('loginToWatch')}
            </span>
          )}
        </button>
      )}
      {state.kind === 'error' && (
        <div
          role="alert"
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 p-6 text-center"
        >
          <AlertCircle className="size-8 text-danger" aria-hidden />
          <p className="max-w-sm text-sm text-white/90">
            {state.code === 'notReady' ? t('notReady') : t('error')}
          </p>
          <button
            type="button"
            onClick={() => void start()}
            className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20"
          >
            {t('retry')}
          </button>
        </div>
      )}
    </div>
  );
}
