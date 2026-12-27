'use client';

import { useQuery } from '@tanstack/react-query';
import { Music2, Shapes } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { AlbumCard, ArtistCard, GenreTile, PlaylistCard } from '@/components/cards/catalog-cards';
import { usePlayContext } from '@/components/cards/use-play-context';
import { ActionBar } from '@/components/detail/detail-hero';
import { usePageChrome } from '@/components/layout/page-chrome';
import { TrackList } from '@/components/track/track-list';
import { PlayButton } from '@/components/ui/play-button';
import { SectionHeader, Shelf } from '@/components/ui/shelf';
import { Skel, TrackListSkeleton } from '@/components/ui/skeletons';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { api, isApiError } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { NotFoundState } from './not-found-state';

export function GenresView() {
  const t = useTranslations('genres');
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: qk.genres,
    queryFn: api.genres,
  });
  usePageChrome(t('title'));
  return (
    <div className="px-4 pb-10 pt-2 md:px-6 lg:px-8">
      <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">{t('title')}</h1>
      <p className="mt-1.5 text-fg-2">{t('subtitle')}</p>
      {isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : data && data.length === 0 ? (
        <EmptyState icon={Shapes} title={t('empty')} description={t('emptyHint')} />
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
          {isLoading || !data
            ? Array.from({ length: 10 }, (_, i) => (
                <Skel key={i} className="aspect-[16/10] rounded-xl" />
              ))
            : data.map((g) => <GenreTile key={g.id} genre={g} />)}
        </div>
      )}
    </div>
  );
}

export function GenreView({ id }: { id: string }) {
  const t = useTranslations();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: qk.genre(id),
    queryFn: () => api.genre(id),
  });
  usePageChrome(data?.name, data?.colors[1]);
  const { playing, loading, toggle } = usePlayContext(
    `genre-${id}`,
    'other',
    async () => data?.topTracks ?? (await api.genre(id)).topTracks,
    qk.genre(id),
  );

  if (isError)
    return isApiError(error) && error.statusCode === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState onRetry={() => void refetch()} />
    );
  return (
    <div>
      {/* `isolate` yo'q: fon (-z-10) hero'dan pastga cho'ziladi va ActionBar'ni yopmasligi kerak (DetailHero kabi). */}
      <div className="relative">
        <div
          aria-hidden
          className="absolute inset-x-0 -top-[var(--header-h)] -z-10 h-[calc(100%+var(--header-h)+220px)]"
          style={{
            background: data
              ? `linear-gradient(180deg, ${data.colors[0]} 0%, color-mix(in srgb, ${data.colors[1]} 45%, #09090b) 55%, #09090b 100%)`
              : '#18181b',
          }}
        />
        <div className="px-4 pb-4 pt-10 md:px-6 md:pt-16 lg:px-8">
          {data ? (
            <h1 className="text-5xl font-black tracking-tight text-white md:text-7xl">
              {data.name}
            </h1>
          ) : (
            <Skel className="h-14 w-64" />
          )}
        </div>
      </div>
      <ActionBar>
        <PlayButton
          playing={playing}
          loading={loading}
          onClick={() => void toggle()}
          label={t('a11y.playCollection', { title: data?.name ?? '' })}
          size="lg"
        />
      </ActionBar>
      <div className="space-y-10 px-4 pb-10 md:px-6 lg:px-8">
        <section aria-labelledby="g-top">
          <SectionHeader title={t('genre.topTracks')} id="g-top" />
          <div className="-mx-2">
            {isLoading || !data ? (
              <TrackListSkeleton rows={5} />
            ) : data.topTracks.length === 0 ? (
              <EmptyState icon={Music2} title={t('genre.empty')} className="py-8" />
            ) : (
              <TrackList
                tracks={data.topTracks.slice(0, 10)}
                source="other"
                contextId={`genre-${id}`}
                showPlays
              />
            )}
          </div>
        </section>
        {data && data.playlists.length > 0 && (
          <Shelf title={t('genre.playlists')}>
            {data.playlists.map((p) => (
              <PlaylistCard key={p.id} playlist={p} />
            ))}
          </Shelf>
        )}
        {data && data.albums.length > 0 && (
          <Shelf title={t('genre.albums')}>
            {data.albums.map((a) => (
              <AlbumCard key={a.id} album={a} showYear={false} />
            ))}
          </Shelf>
        )}
        {data && data.artists.length > 0 && (
          <Shelf title={t('genre.artists')}>
            {data.artists.map((a) => (
              <ArtistCard key={a.id} artist={a} />
            ))}
          </Shelf>
        )}
      </div>
    </div>
  );
}
