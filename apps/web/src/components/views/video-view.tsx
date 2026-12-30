'use client';

import { useQuery } from '@tanstack/react-query';
import { Music2 } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { usePageChrome } from '@/components/layout/page-chrome';
import { ExplicitBadge } from '@/components/ui/badges';
import { CoverImage } from '@/components/ui/cover-image';
import { Skel } from '@/components/ui/skeletons';
import { ErrorState } from '@/components/ui/states';
import { VideoCard } from '@/components/video/video-card';
import { VideoPlayer } from '@/components/video/video-player';
import { api, isApiError } from '@/lib/api';
import { formatCompact, formatDate } from '@/lib/utils/format';
import { getPlayerStore } from '@/stores/player-instance';
import { NotFoundState } from './not-found-state';

export const videoKey = (id: string) => ['video', id] as const;

/** Klip sahifasi: pleyer, ma'lumot, bog'langan qo'shiq va shu artistning boshqa kliplari. */
export function VideoView({ id }: { id: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: videoKey(id),
    queryFn: () => api.videos.get(id),
  });
  usePageChrome(data?.title, data ? '#18181b' : null);

  if (isError)
    return isApiError(error) && error.statusCode === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState onRetry={() => void refetch()} />
    );
  if (isLoading || !data)
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 md:px-6 lg:px-8">
        <Skel className="aspect-video w-full rounded-2xl" />
        <Skel className="mt-5 h-8 w-2/3" />
        <Skel className="mt-3 h-5 w-1/3" />
      </div>
    );

  const artist = data.artists[0];
  return (
    <div className="mx-auto grid max-w-7xl gap-8 px-4 py-6 md:px-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:px-8">
      <div className="min-w-0">
        <VideoPlayer key={data.id} video={data} />
        <p className="mt-5 text-xs font-bold uppercase tracking-wider text-accent">
          {t(`video.types.${data.type}`)}
        </p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight md:text-3xl">
          <span className="min-w-0 [overflow-wrap:anywhere]">{data.title}</span>
          {data.explicit && <ExplicitBadge />}
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-fg-2">
          {artist && (
            <Link
              href={`/artist/${artist.id}`}
              className="inline-flex items-center gap-2 font-bold text-fg hover:underline"
            >
              <CoverImage
                src={artist.avatarUrl}
                alt=""
                rounded="full"
                kind="artist"
                className="size-7"
              />
              {data.artists.map((a) => a.name).join(', ')}
            </Link>
          )}
          <span>{t('video.views', { count: formatCompact(data.viewCount, locale) })}</span>
          {data.publishedAt && <span>{formatDate(data.publishedAt, locale)}</span>}
          {data.source === 'youtube' && <span>{t('video.youtube')}</span>}
        </div>
        {data.track && (
          <button
            type="button"
            onClick={() =>
              void getPlayerStore().getState().playQueue([data.track!], 0, 'other', data.track!.id)
            }
            className="mt-5 flex w-full max-w-md items-center gap-3 rounded-2xl bg-surface p-3 text-left transition-colors hover:bg-hover"
          >
            <CoverImage src={data.track.coverUrl} alt="" className="size-12 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{data.track.title}</span>
              <span className="block truncate text-sm text-fg-2">{t('video.openTrack')}</span>
            </span>
            <Music2 className="size-5 shrink-0 text-accent" aria-hidden />
          </button>
        )}
        {data.description && (
          <section
            aria-labelledby="video-desc"
            className="mt-6 max-w-3xl rounded-2xl bg-surface p-5"
          >
            <h2 id="video-desc" className="text-sm font-bold">
              {t('video.description')}
            </h2>
            <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-fg-2">
              {data.description}
            </p>
          </section>
        )}
      </div>
      {data.more.length > 0 && (
        <aside aria-labelledby="more-videos">
          <h2 id="more-videos" className="mb-2 px-1 text-xl font-bold tracking-tight">
            {t('video.more')}
          </h2>
          <div role="list" className="-mx-1 grid gap-1 sm:grid-cols-2 lg:grid-cols-1">
            {data.more.map((v) => (
              <VideoCard key={v.id} video={v} />
            ))}
          </div>
        </aside>
      )}
    </div>
  );
}
