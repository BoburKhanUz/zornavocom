'use client';

import { useQuery } from '@tanstack/react-query';
import { Shuffle } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { AlbumCard } from '@/components/cards/catalog-cards';
import { usePlayContext } from '@/components/cards/use-play-context';
import { ReportButton } from '@/components/account/report-dialog';
import { ActionBar, DetailHero, Dot } from '@/components/detail/detail-hero';
import { usePageChrome } from '@/components/layout/page-chrome';
import { ShareButton, ToggleChip } from '@/components/social/action-buttons';
import { WaveButton } from '@/components/oqim/wave';
import { useSaveAlbum } from '@/hooks/use-social';
import type { AlbumDetail } from '@/lib/api/schemas';
import { TrackList } from '@/components/track/track-list';
import { ShuffleOnlyHint } from '@/components/premium/shuffle-only-hint';
import { CoverImage } from '@/components/ui/cover-image';
import { IconButton } from '@/components/ui/icon-button';
import { PlayButton } from '@/components/ui/play-button';
import { Shelf } from '@/components/ui/shelf';
import { HeroSkeleton, TrackListSkeleton } from '@/components/ui/skeletons';
import { ErrorState } from '@/components/ui/states';
import { useDominantColor } from '@/hooks/use-dominant-color';
import { api } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { formatDate, yearOf } from '@/lib/utils/format';
import { getPlayerStore } from '@/stores/player-instance';
import { NotFoundState } from './not-found-state';
import { isApiError } from '@/lib/api';

export function totalDurationLabel(
  t: (k: string, v: Record<string, number>) => string,
  sec: number,
) {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return h > 0
    ? t('album.totalDurationLong', { hours: h, minutes: m })
    : t('album.totalDuration', { minutes: m });
}

function SaveAlbumButton({ album }: { album: AlbumDetail }) {
  const t = useTranslations('social');
  const { saved, toggle, pending } = useSaveAlbum(album);
  return (
    <ToggleChip
      active={saved}
      onClick={toggle}
      busy={pending}
      label={t('save')}
      activeLabel={t('saved')}
    />
  );
}

export function AlbumView({ id }: { id: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: qk.album(id),
    queryFn: () => api.album(id),
  });
  const color = useDominantColor(data?.coverUrl);
  usePageChrome(data?.title, data ? color : null);
  const { playing, loading, toggle } = usePlayContext(
    id,
    'album',
    async () => data?.tracks ?? (await api.album(id)).tracks,
    qk.album(id),
  );

  if (isError)
    return isApiError(error) && error.statusCode === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState onRetry={() => void refetch()} />
    );
  if (isLoading || !data)
    return (
      <div>
        <HeroSkeleton />
        <div className="px-4 md:px-6 lg:px-8">
          <div className="skeleton my-4 size-14 rounded-full" />
          <TrackListSkeleton rows={6} showAlbum={false} />
        </div>
      </div>
    );

  const artist = data.artists[0];
  return (
    <div>
      <DetailHero
        color={color}
        coverUrl={data.coverUrl}
        title={data.title}
        label={t(`album.type.${data.type}`)}
        meta={
          <>
            {artist && (
              <Link
                href={`/artist/${artist.id}`}
                className="inline-flex items-center gap-2 font-bold text-white hover:underline"
              >
                <CoverImage
                  src={artist.avatarUrl}
                  alt=""
                  rounded="full"
                  kind="artist"
                  className="size-6"
                />
                {artist.name}
              </Link>
            )}
            <Dot />
            <span>{yearOf(data.releaseDate)}</span>
            <Dot />
            <span>
              {t('common.tracks', { count: data.tracks.length })}
              <span className="text-white/70">
                , {totalDurationLabel(t, data.totalDurationSec)}
              </span>
            </span>
          </>
        }
      />
      <ActionBar>
        <PlayButton
          playing={playing}
          loading={loading}
          onClick={() => void toggle()}
          label={playing ? t('player.pause') : t('a11y.playCollection', { title: data.title })}
          size="lg"
        />
        <IconButton
          label={t('common.shuffle')}
          size="lg"
          onClick={() => {
            const p = getPlayerStore().getState();
            if (!p.shuffle) p.toggleShuffle();
            void p.playQueue(
              data.tracks,
              Math.floor(Math.random() * data.tracks.length),
              'album',
              id,
            );
          }}
        >
          <Shuffle className="size-6" aria-hidden />
        </IconButton>
        <SaveAlbumButton album={data} />
        <WaveButton target={{ type: 'album', id: data.id, title: data.title }} />
        <ShareButton target={{ type: 'album', id: data.id, title: data.title }} />
        <ReportButton targetType="album" targetId={data.id} className="ml-auto" />
      </ActionBar>
      <div className="px-2 md:px-4 lg:px-6">
        <ShuffleOnlyHint className="mx-1 mb-3" />
        <TrackList
          tracks={data.tracks}
          source="album"
          contextId={id}
          showAlbum={false}
          showCover={false}
          showHeader
          label={data.title}
        />
        <div className="mt-6 space-y-0.5 px-3 text-xs text-fg-3">
          <p>{formatDate(data.releaseDate, locale)}</p>
          {data.label && (
            <p>
              ℗ {yearOf(data.releaseDate)} {data.label}
            </p>
          )}
        </div>
      </div>
      {data.moreByArtist.length > 0 && artist && (
        <div className="mt-10 px-4 pb-10 md:px-6 lg:px-8">
          <Shelf title={t('album.moreBy', { artist: artist.name })} href={`/artist/${artist.id}`}>
            {data.moreByArtist.map((a) => (
              <AlbumCard key={a.id} album={a} />
            ))}
          </Shelf>
        </div>
      )}
    </div>
  );
}
