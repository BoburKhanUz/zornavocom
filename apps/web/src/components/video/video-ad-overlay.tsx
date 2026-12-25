'use client';

import type { VideoAd } from '@zornavo/shared';
import { ExternalLink, SkipForward, Volume2, VolumeX } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { adsApi } from '@/lib/ads/ads-api';
import { createVideoAdSession, type VideoAdOutcome } from '@/lib/ads/video-ad';
import { attachVideoSource } from '@/lib/media/hls-attach';

/**
 * Klip oldidan video reklama (pre-roll). Reklama boshlangach (`playing`) impression yuboriladi; tugasa — `complete`,
 * o'tkazilsa (faqat `skippableAfterMs` dan keyin) — `skip`. Xato bo'lsa klip reklamasiz boshlanadi (`onDone`).
 * Bosish havolasi: `<a target=_blank rel="noopener noreferrer sponsored">`, faqat http(s).
 */
export function VideoAdOverlay({
  ad,
  onDone,
}: {
  ad: VideoAd;
  onDone: (outcome: VideoAdOutcome) => void;
}) {
  const t = useTranslations('ads');
  const ref = useRef<HTMLVideoElement>(null);
  const session = useMemo(() => createVideoAdSession(ad, { api: adsApi }), [ad]);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [started, setStarted] = useState(false);
  const [muted, setMuted] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const el = ref.current;
    if (!el || !ad.mediaUrl) {
      done.current(session.failed(0));
      return;
    }
    const now = () => el.currentTime * 1000;
    const fail = () => done.current(session.failed(now()));
    const detach = attachVideoSource(el, ad.mediaUrl, { onFatal: fail, autoplay: false });
    const tryPlay = () =>
      el.play().catch(() => {
        // Avtoijro (ovoz bilan) bloklansa — ovozsiz davom etamiz; foydalanuvchi ovozni yoqishi mumkin.
        el.muted = true;
        setMuted(true);
        el.play().catch(fail);
      });
    const onPlaying = () => {
      session.started();
      setStarted(true);
    };
    const onTime = () => setElapsedMs(now());
    const onEnded = () => done.current(session.ended(now()));
    el.addEventListener('playing', onPlaying);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('ended', onEnded);
    el.addEventListener('error', fail);
    el.addEventListener('loadedmetadata', tryPlay, { once: true });
    if (el.readyState >= 1) void tryPlay();
    return () => {
      el.removeEventListener('playing', onPlaying);
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('error', fail);
      el.removeEventListener('loadedmetadata', tryPlay);
      detach();
    };
  }, [ad, session]);

  const clock = session.clock(elapsedMs);
  const skippable = ad.skippableAfterMs !== null;
  // Skip tugmasi faollashganda fokusni o'tkazmaymiz (klaviatura foydalanuvchisini chalg'itmaslik) — faqat e'lon qilamiz.
  const skipAnnounce = skippable && clock.canSkip ? t('skipNow') : '';
  const pct = ad.durationMs ? Math.min(100, (elapsedMs / ad.durationMs) * 100) : 0;

  return (
    <div
      role="region"
      aria-roledescription={t('label')}
      aria-label={t('videoRegion')}
      className="absolute inset-0 z-10 bg-black"
      data-testid="video-ad"
    >
      <video
        ref={ref}
        playsInline
        preload="auto"
        muted={muted}
        aria-label={ad.title ? `${t('label')}: ${ad.title}` : t('playingAd')}
        className="size-full bg-black object-contain"
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 bg-gradient-to-b from-black/70 to-transparent p-3 md:p-4">
        <p className="flex min-w-0 items-center gap-2 text-xs font-semibold text-white md:text-sm">
          <span className="shrink-0 rounded bg-accent px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-on-accent md:text-xs">
            {t('label')}
          </span>
          {clock.remainingSec !== null && started && (
            <span className="tabular-nums">{t('adEndsIn', { seconds: clock.remainingSec })}</span>
          )}
        </p>
        <button
          type="button"
          onClick={() => {
            const el = ref.current;
            if (!el) return;
            el.muted = !muted;
            setMuted(!muted);
          }}
          aria-label={muted ? t('unmute') : t('mute')}
          aria-pressed={muted}
          className="pointer-events-auto flex size-10 shrink-0 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
        >
          {muted ? (
            <VolumeX className="size-5" aria-hidden />
          ) : (
            <Volume2 className="size-5" aria-hidden />
          )}
        </button>
      </div>
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-black/80 to-transparent p-3 pb-4 md:p-4 md:pb-5">
        <div className="min-w-0">
          {ad.title && (
            <p className="truncate text-sm font-semibold text-white md:text-base">{ad.title}</p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {session.clickUrl && (
              <a
                href={session.clickUrl}
                target="_blank"
                rel="noopener noreferrer sponsored"
                onClick={() => {
                  session.trackClick();
                  ref.current?.pause();
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-semibold text-on-accent hover:brightness-110"
              >
                {t('learnMore')}
                <ExternalLink className="size-4" aria-hidden />
              </a>
            )}
            <Link
              href="/premium"
              className="text-xs font-semibold text-accent hover:underline md:text-sm"
            >
              {t('removeVideoAds')}
            </Link>
          </div>
        </div>
        {skippable && (
          <button
            type="button"
            disabled={!clock.canSkip}
            onClick={() => {
              if (session.skip(elapsedMs)) onDone('skipped');
            }}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-md border border-white/30 bg-black/70 px-4 text-sm font-semibold text-white tabular-nums transition hover:bg-black/90 disabled:cursor-default disabled:text-white/80 disabled:hover:bg-black/70"
          >
            {clock.canSkip ? (
              <>
                {t('skip')}
                <SkipForward className="size-4" aria-hidden />
              </>
            ) : (
              t('skipIn', { seconds: clock.skipInSec })
            )}
          </button>
        )}
      </div>
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
        <div
          className="h-full bg-accent transition-[width] duration-300 ease-linear"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div aria-live="polite" className="sr-only">
        {started ? t('playingAd') : ''} {skipAnnounce}
      </div>
    </div>
  );
}
