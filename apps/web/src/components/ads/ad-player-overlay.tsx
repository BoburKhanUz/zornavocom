'use client';

import { Megaphone, Pause, Play, SkipForward } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { CoverImage } from '@/components/ui/cover-image';
import { Button } from '@/components/ui/button';
import { getAdController, useAdState } from '@/stores/player-instance';

/**
 * Audio reklama vaqtida pleyer paneli (desktop) va mini pleyer (mobil) ustini qoplaydi: "Reklama" belgisi,
 * qolgan vaqt, o'tkazish (kreativ ruxsat bergandan keyin), "Batafsil" (bosish qayd etiladi) va hamroh banner.
 */
export function AdPlayerOverlay() {
  const t = useTranslations('ads');
  const ad = useAdState((s) => s.ad);
  const companion = useAdState((s) => s.companion);
  const position = useAdState((s) => s.position);
  const duration = useAdState((s) => s.duration);
  const playing = useAdState((s) => s.playing);
  if (!ad) return null;
  const c = getAdController();
  const left = Math.max(0, Math.ceil((duration || (ad.durationMs ?? 0) / 1000) - position));
  const skipAt =
    ad.skippableAfterMs === null
      ? null
      : Math.max(0, Math.ceil(ad.skippableAfterMs / 1000 - position));
  const pct = duration ? Math.min(100, (position / duration) * 100) : 0;
  const image = companion?.mediaUrl ?? null;

  return (
    <div
      role="region"
      aria-label={t('playingAd')}
      data-testid="ad-overlay"
      className="fixed inset-x-2 bottom-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom)+6px)] z-[45] md:inset-x-0 md:bottom-0"
    >
      <div className="relative flex min-h-[var(--mini-player-h)] items-center gap-3 overflow-hidden rounded-xl border border-accent/30 bg-elevated/95 px-3 py-2 shadow-pop backdrop-blur-xl md:h-[var(--player-h)] md:rounded-none md:border-x-0 md:border-b-0 md:px-5">
        {image ? (
          <button
            type="button"
            onClick={() => void c.click(companion!)}
            className="shrink-0"
            aria-label={`${t('learnMore')}: ${companion!.title ?? ''}`}
          >
            <CoverImage src={image} alt="" className="size-11 md:size-14" rounded="md" />
          </button>
        ) : (
          <span
            aria-hidden
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-md bg-accent/15 text-accent md:size-14"
          >
            <Megaphone className="size-6" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-accent">
            <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] text-on-accent">
              {t('label')}
            </span>
            <span aria-live="polite">{t('adEndsIn', { seconds: left })}</span>
          </p>
          <p className="truncate text-sm font-semibold">{ad.title ?? t('sponsored')}</p>
          {ad.body && <p className="hidden truncate text-xs text-fg-2 sm:block">{ad.body}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1 md:gap-2">
          <button
            type="button"
            onClick={() => c.togglePause()}
            aria-label={playing ? t('pause') : t('play')}
            className="flex size-10 items-center justify-center rounded-full bg-fg text-bg active:scale-95"
          >
            {playing ? (
              <Pause className="size-5" aria-hidden />
            ) : (
              <Play className="size-5" aria-hidden />
            )}
          </button>
          {ad.clickUrl && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void c.click(ad)}
              className="hidden sm:inline-flex"
            >
              {t('learnMore')}
            </Button>
          )}
          {skipAt !== null &&
            (skipAt > 0 ? (
              <span className="hidden px-2 text-xs text-fg-3 md:inline">
                {t('skipIn', { seconds: skipAt })}
              </span>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => c.skip()}>
                <SkipForward className="size-4" aria-hidden />
                <span className="hidden sm:inline">{t('skip')}</span>
              </Button>
            ))}
          <Link
            href="/premium"
            className="hidden text-xs font-semibold text-accent hover:underline lg:inline"
          >
            {t('removeAds')}
          </Link>
        </div>
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-[2px] bg-white/10">
          <div
            className="h-full bg-accent transition-[width] duration-300 ease-linear"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    </div>
  );
}
