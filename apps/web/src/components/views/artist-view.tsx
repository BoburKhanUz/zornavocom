'use client';

import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { Music2, Shuffle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { AlbumCard, ArtistCard } from '@/components/cards/catalog-cards';
import { usePlayContext } from '@/components/cards/use-play-context';
import { ReportButton } from '@/components/account/report-dialog';
import { ActionBar, DetailHero } from '@/components/detail/detail-hero';
import { usePageChrome } from '@/components/layout/page-chrome';
import { ShareButton } from '@/components/social/action-buttons';
import { WaveButton } from '@/components/oqim/wave';
import { TrackList } from '@/components/track/track-list';
import { MediaExtras } from '@/components/video/media-extras';
import { VerifiedBadge } from '@/components/ui/badges';
import { IconButton } from '@/components/ui/icon-button';
import { PlayButton } from '@/components/ui/play-button';
import { SectionHeader, Shelf } from '@/components/ui/shelf';
import { HeroSkeleton, TrackListSkeleton } from '@/components/ui/skeletons';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useDominantColor } from '@/hooks/use-dominant-color';
import { useFollow } from '@/hooks/use-library';
import { api, isApiError } from '@/lib/api';
import type { ArtistDetail } from '@/lib/api/schemas';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils/cn';
import { formatNumber } from '@/lib/utils/format';
import { getPlayerStore } from '@/stores/player-instance';
import { NotFoundState } from './not-found-state';

function FollowButton({ artist }: { artist: ArtistDetail }) {
  const t = useTranslations('artist');
  const { following, toggle } = useFollow(artist, artist.following);
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.95 }}
      onClick={toggle}
      aria-pressed={following}
      className={cn(
        'h-9 whitespace-nowrap rounded-full border px-5 text-sm font-bold transition-colors',
        following
          ? 'border-accent/60 text-accent hover:border-accent'
          : 'border-white/30 text-fg hover:border-white hover:scale-[1.02]',
      )}
    >
      {following ? t('following') : t('follow')}
    </motion.button>
  );
}

export function ArtistView({ id }: { id: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const [showAll, setShowAll] = useState(false);
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: qk.artist(id),
    queryFn: () => api.artist(id),
  });
  const color = useDominantColor(data?.avatarUrl);
  usePageChrome(data?.name, data ? color : null);
  const { playing, loading, toggle } = usePlayContext(
    id,
    'artist',
    async () => data?.topTracks ?? (await api.artist(id)).topTracks,
    qk.artist(id),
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
          <TrackListSkeleton rows={5} />
        </div>
      </div>
    );

  const top = data.topTracks.slice(0, showAll ? 10 : 5);
  return (
    <div>
      <DetailHero
        color={color}
        coverUrl={data.avatarUrl}
        round
        title={data.name}
        label={
          data.ai ? (
            <span className="inline-flex items-center gap-1.5 normal-case tracking-normal">
              {data.verified && <VerifiedBadge className="size-5" />}
              <span className="text-sm font-semibold">{t('common.aiArtist')}</span>
            </span>
          ) : data.verified ? (
            <span className="inline-flex items-center gap-1.5 normal-case tracking-normal">
              <VerifiedBadge className="size-5" />
              <span className="text-sm font-semibold">{t('artist.verified')}</span>
            </span>
          ) : (
            t('artist.label')
          )
        }
        meta={
          <span className="font-medium">
            {t('artist.monthlyListeners', { count: formatNumber(data.monthlyListeners, locale) })}
          </span>
        }
      />
      <ActionBar>
        <PlayButton
          playing={playing}
          loading={loading}
          onClick={() => void toggle()}
          label={playing ? t('player.pause') : t('a11y.playCollection', { title: data.name })}
          size="lg"
        />
        <IconButton
          label={t('common.shuffle')}
          size="lg"
          onClick={() => {
            const p = getPlayerStore().getState();
            if (!p.shuffle) p.toggleShuffle();
            void p.playQueue(
              data.topTracks,
              Math.floor(Math.random() * data.topTracks.length),
              'artist',
              id,
            );
          }}
        >
          <Shuffle className="size-6" aria-hidden />
        </IconButton>
        <FollowButton artist={data} />
        <WaveButton target={{ type: 'artist', id: data.id, title: data.name }} />
        <ShareButton target={{ type: 'artist', id: data.id, title: data.name }} />
        <ReportButton targetType="artist" targetId={data.id} className="ml-auto" />
      </ActionBar>

      <div className="space-y-10 px-4 pb-10 md:px-6 lg:px-8">
        <section aria-labelledby="popular">
          <SectionHeader title={t('artist.popular')} id="popular" />
          <div className="-mx-2">
            {top.length === 0 ? (
              <EmptyState icon={Music2} title={t('artist.noTracks')} className="py-8" />
            ) : (
              <TrackList
                tracks={top}
                source="artist"
                contextId={id}
                showPlays
                label={t('artist.popular')}
              />
            )}
          </div>
          {data.topTracks.length > 5 && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="mt-3 rounded-full px-3 py-2 text-sm font-bold text-fg-2 hover:text-fg"
            >
              {showAll ? t('artist.showLess') : t('artist.showMore')}
            </button>
          )}
        </section>

        {data.albums.length > 0 && (
          <Shelf title={t('artist.discography')}>
            {data.albums.map((a) => (
              <AlbumCard key={a.id} album={a} />
            ))}
          </Shelf>
        )}

        <MediaExtras kind="artist" id={data.id} />

        {data.bio && (
          <section aria-labelledby="about" className="max-w-3xl">
            <SectionHeader title={t('artist.about')} id="about" />
            <div
              className="relative overflow-hidden rounded-2xl p-6 md:p-8"
              style={{
                background: `linear-gradient(135deg, color-mix(in srgb, ${color} 55%, #18181b), #121214)`,
              }}
            >
              <p className="text-base font-semibold text-white">
                {t('artist.followers', { count: formatNumber(data.followers, locale) })}
              </p>
              <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-white/85">{data.bio}</p>
            </div>
          </section>
        )}

        {data.related.length > 0 && (
          <Shelf title={t('artist.related')}>
            {data.related.map((a) => (
              <ArtistCard key={a.id} artist={a} />
            ))}
          </Shelf>
        )}
      </div>
    </div>
  );
}
