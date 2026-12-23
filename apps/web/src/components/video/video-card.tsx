'use client';

import type { VideoSummary } from '@zornavo/shared';
import { Clapperboard, Play } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { ExplicitBadge } from '@/components/ui/badges';
import { cn } from '@/lib/utils/cn';
import { formatCompact, formatDuration } from '@/lib/utils/format';
import { safeUrl } from '@/lib/utils/safe-url';

/** 16:9 muqova kadri; rasm bo'lmasa — brend fonida belgi. */
export function VideoThumb({
  url,
  className,
  priority,
}: {
  url: string | null;
  className?: string;
  priority?: boolean;
}) {
  const src = safeUrl(url);
  return (
    <div className={cn('relative aspect-video overflow-hidden rounded-lg bg-elevated', className)}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- CDN/YouTube muqovasi (imzolanmagan ochiq havola)
        <img
          src={src}
          alt=""
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          className="size-full object-cover"
        />
      ) : (
        <div className="flex size-full items-center justify-center bg-gradient-to-br from-accent/20 to-transparent text-fg-3">
          <Clapperboard className="size-8" aria-hidden />
        </div>
      )}
    </div>
  );
}

export function VideoCard({ video, priority }: { video: VideoSummary; priority?: boolean }) {
  const t = useTranslations('video');
  const locale = useLocale();
  return (
    <div role="listitem" className="snap-start p-1">
      <Link
        href={`/video/${video.slug || video.id}`}
        className="group block rounded-xl p-2 transition-colors hover:bg-white/[0.06] focus-visible:bg-white/[0.06]"
        aria-label={t('play', { title: video.title })}
      >
        <div className="relative">
          <VideoThumb url={video.thumbnailUrl} priority={priority} />
          <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
            <span className="flex size-12 items-center justify-center rounded-full bg-accent text-on-accent shadow-glow">
              <Play className="ml-0.5 size-6 fill-current" aria-hidden />
            </span>
          </span>
          {video.durationSec ? (
            <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-white">
              {formatDuration(video.durationSec)}
            </span>
          ) : null}
        </div>
        <p className="mt-2 line-clamp-2 font-semibold leading-snug">{video.title}</p>
        <p className="mt-0.5 flex items-center gap-1.5 truncate text-sm text-fg-2">
          {video.explicit && <ExplicitBadge />}
          <span className="truncate">
            {video.artists.map((a) => a.name).join(', ')}
            {' • '}
            {t('views', { count: formatCompact(video.viewCount, locale) })}
          </span>
        </p>
      </Link>
    </div>
  );
}

/** Gorizontal kliplar qatori (kartalar oddiy javondan kengroq — 16:9). */
export function VideoRow({
  title,
  videos,
  id,
}: {
  title: string;
  videos: VideoSummary[];
  id: string;
}) {
  if (!videos.length) return null;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-2 px-1 text-xl font-bold tracking-tight md:text-2xl">
        {title}
      </h2>
      <div
        role="list"
        aria-label={title}
        className="no-scrollbar -mx-1 grid snap-x snap-mandatory auto-cols-[78%] grid-flow-col overflow-x-auto overscroll-x-contain sm:auto-cols-[46%] md:auto-cols-[38%] lg:auto-cols-[31%] xl:auto-cols-[24%] 2xl:auto-cols-[19%]"
      >
        {videos.map((v, i) => (
          <VideoCard key={v.id} video={v} priority={i < 2} />
        ))}
      </div>
    </section>
  );
}
