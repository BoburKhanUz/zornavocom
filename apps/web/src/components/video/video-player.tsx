'use client';

import type { VideoPlayback, VideoSummary } from '@zornavo/shared';
import { AlertCircle, Loader2, Play } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { useIsAuthed } from '@/hooks/use-library';
import { api, isApiError } from '@/lib/api';
import { attachVideoSource } from '@/lib/media/hls-attach';
import { createViewTracker, viewThresholdSec } from '@/lib/media/media';
import { cn } from '@/lib/utils/cn';
import { safeUrl } from '@/lib/utils/safe-url';
import { getPlayerStore } from '@/stores/player-instance';
import { useAuth } from '@/stores/auth';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { VideoAdOverlay } from './video-ad-overlay';
import { VideoThumb } from './video-card';

type State =
  | { kind: 'idle' }
  /** YouTube klip: ma'lumot uzatilishi haqida ogohlantirish — tanlovgacha hech narsa yuklanmaydi. */
  | { kind: 'notice' }
  | { kind: 'loading' }
  | { kind: 'ready'; playback: VideoPlayback; adDone: boolean }
  | { kind: 'error'; code: 'notReady' | 'error' };

/**
 * Klip pleyeri. Bosilmaguncha faqat muqova (tarmoq so'rovi yo'q). Bosilganda `POST /videos/:id/play`:
 * HLS — `<video>` + hls.js (Safari'da native), YouTube — youtube-nocookie iframe (sandbox).
 * YouTube'da avval ogohlantirish chiqadi: `play` so'rovi va iframe faqat «Davom etish»dan keyin. Ruxsat shu
 * qurilmada shu akkaunt uchun eslab qolinadi (bekor qilish — «Maxfiylik»); rad etilsa keyingi safar yana so'raladi.
 * Ko'rish `min(30 s, davomiylik/2)` dan keyin bir marta `POST /videos/:id/views` ga yuboriladi.
 * Musiqa pleyeri ijro etayotgan bo'lsa — to'xtatiladi.
 * Javobda `ad` bo'lsa (bepul foydalanuvchi, chastota serverda) — avval pre-roll (`VideoAdOverlay`), keyin klip.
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

  const start = async (youtubeAccepted = false) => {
    if (!authed) {
      useUi.getState().openLogin('play');
      return;
    }
    if (video.source === 'youtube') {
      const { youtubeConsentUserId, setYoutubeConsent } = useSettings.getState();
      const userId = useAuth.getState().user?.id;
      if (youtubeAccepted) {
        if (userId) setYoutubeConsent(userId);
      } else if (!userId || youtubeConsentUserId !== userId) {
        setState({ kind: 'notice' });
        return;
      }
    }
    setState({ kind: 'loading' });
    getPlayerStore().getState().pause();
    try {
      const playback = await api.videos.play(video.id);
      setState({ kind: 'ready', playback, adDone: !(playback.kind === 'hls' && playback.ad) });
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

  // HLS ulash + ko'rish hisobi (pre-roll tugagandan keyin)
  const playback = state.kind === 'ready' ? state.playback : null;
  const adDone = state.kind === 'ready' && state.adDone;
  const prerollAd = playback?.kind === 'hls' && !adDone ? playback.ad : null;
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !playback || playback.kind !== 'hls' || !adDone) return;
    const fail = () => setState({ kind: 'error', code: 'error' });
    const detach = attachVideoSource(el, playback.url, { onFatal: fail });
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
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('pause', onBreak);
      el.removeEventListener('seeking', onBreak);
      el.removeEventListener('error', fail);
      document.removeEventListener('visibilitychange', onVisibility);
      detach();
    };
  }, [playback, adDone, video.id, video.durationSec]);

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
    <div
      className={cn(
        'relative w-full overflow-hidden rounded-2xl bg-black shadow-pop',
        // Ogohlantirish matni kichik telefonda 16:9 ga sig'maydi — balandlik matnga moslashadi
        state.kind === 'notice' ? 'grid min-h-56 place-items-center md:min-h-96' : 'aspect-video',
      )}
    >
      {state.kind === 'notice' && (
        <div
          role="group"
          aria-labelledby="youtube-notice-title"
          data-testid="youtube-notice"
          className="flex max-w-lg flex-col items-center gap-3 p-6 text-center"
        >
          <h2 id="youtube-notice-title" className="text-lg font-bold text-white">
            {t('youtubeNotice.title')}
          </h2>
          <p className="text-sm leading-relaxed text-white/80">{t('youtubeNotice.text')}</p>
          <a
            href="https://policies.google.com/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-accent underline"
          >
            {t('youtubeNotice.policy')}
          </a>
          <div className="mt-1 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              autoFocus
              onClick={() => void start(true)}
              className="min-h-11 rounded-full bg-accent px-6 font-semibold text-on-accent hover:brightness-110"
            >
              {t('youtubeNotice.continue')}
            </button>
            <button
              type="button"
              onClick={() => setState({ kind: 'idle' })}
              className="min-h-11 rounded-full bg-white/10 px-6 font-semibold text-white hover:bg-white/20"
            >
              {t('youtubeNotice.cancel')}
            </button>
          </div>
        </div>
      )}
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
      {prerollAd && (
        <VideoAdOverlay
          ad={prerollAd}
          onDone={() => setState((s) => (s.kind === 'ready' ? { ...s, adDone: true } : s))}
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
      {!playback && state.kind !== 'notice' && (
        <button
          type="button"
          onClick={() => void start()}
          disabled={state.kind === 'loading'}
          // Nom ko'rinadigan matnni ham o'z ichiga oladi (WCAG 2.5.3): mehmon uchun "kirib tomosha qiling".
          aria-label={
            authed
              ? t('play', { title: video.title })
              : `${t('play', { title: video.title })}. ${t('loginToWatch')}`
          }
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
