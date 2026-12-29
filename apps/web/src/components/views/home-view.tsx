'use client';

import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { Music2 } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArtistCard, GenreTile, PlaylistCard, ReleaseCard } from '@/components/cards/catalog-cards';
import { usePlayContext } from '@/components/cards/use-play-context';
import { MoodsSection, RecommendationsSections } from '@/components/social/views';
import { OqimHero } from '@/components/oqim/oqim-hero';
import { TrackList } from '@/components/track/track-list';
import { buttonClass } from '@/components/ui/button';
import { CoverImage } from '@/components/ui/cover-image';
import { PlayPauseIcon } from '@/components/ui/play-button';
import { AdBanner } from '@/components/ads/ad-banner';
import { SectionHeader, Shelf } from '@/components/ui/shelf';
import { VideoRow } from '@/components/video/video-card';
import { HeroSkeleton, ShelfSkeleton, Skel, TrackListSkeleton } from '@/components/ui/skeletons';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useFlag } from '@/lib/listener-config';
import { useDominantColor } from '@/hooks/use-dominant-color';
import { PremieresShelf } from '@/components/presale/premieres-shelf';
import { useIsAuthed } from '@/hooks/use-library';
import { api } from '@/lib/api';
import type { HomeFeed } from '@/lib/api/schemas';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils/cn';

type Greeting = 'morning' | 'afternoon' | 'evening' | 'night';

function Premiere({ premiere }: { premiere: NonNullable<HomeFeed['premiere']> }) {
  const t = useTranslations('home');
  const tc = useTranslations('common');
  const { album } = premiere;
  const color = useDominantColor(album.coverUrl, '#78350f');
  const { playing, loading, toggle } = usePlayContext(
    album.id,
    'recommendation',
    async () => (await api.album(album.id)).tracks,
    qk.album(album.id),
  );
  const artist = album.artists[0];
  return (
    <section
      aria-labelledby="premiere-title"
      className="relative isolate overflow-hidden rounded-3xl border border-white/[0.06] bg-surface"
    >
      <div
        aria-hidden
        className="absolute inset-0 -z-10 transition-colors duration-700"
        style={{
          background: `radial-gradient(90% 120% at 100% 100%, rgb(194 65 12 / 0.55) 0%, transparent 60%), radial-gradient(60% 80% at 85% 20%, ${color} 0%, transparent 70%), linear-gradient(110deg, #0c0c0e 35%, transparent)`,
        }}
      />
      <div className="grid items-center gap-6 p-6 sm:p-8 md:grid-cols-[minmax(0,1fr)_auto] md:gap-10 lg:p-12">
        <div className="min-w-0">
          <span className="inline-flex items-center rounded-full bg-accent px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.14em] text-on-accent">
            {t('premiere')}
          </span>
          <h2
            id="premiere-title"
            className="mt-4 text-5xl font-black uppercase leading-[0.9] tracking-tight [overflow-wrap:anywhere] sm:text-6xl lg:text-7xl"
          >
            {artist?.name}
          </h2>
          <p className="mt-3 text-lg font-medium italic text-accent">{premiere.tagline}</p>
          <p className="mt-3 line-clamp-3 max-w-lg text-[15px] leading-relaxed text-fg-2">
            {premiere.description}
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void toggle()}
              className={buttonClass({ size: 'lg', className: 'min-w-40 uppercase tracking-wide' })}
              aria-busy={loading || undefined}
            >
              <PlayPauseIcon playing={playing} className="size-5" />
              {playing ? tc('pause') : t('listenNow')}
            </button>
            <Link
              href={`/album/${album.id}`}
              className={buttonClass({ variant: 'outline', size: 'lg' })}
            >
              {t('openAlbum')}
            </Link>
          </div>
        </div>
        <motion.div
          initial={{ opacity: 0, rotate: -4, y: 10 }}
          animate={{ opacity: 1, rotate: -2, y: 0 }}
          transition={{ type: 'spring', stiffness: 120, damping: 18, delay: 0.1 }}
          className="hidden md:block"
        >
          <Link href={`/album/${album.id}`} tabIndex={-1} aria-hidden>
            <CoverImage
              src={album.coverUrl}
              alt=""
              priority
              className="w-56 shadow-[0_30px_60px_-15px_rgb(0_0_0/0.8)] ring-1 ring-white/10 lg:w-72"
              rounded="lg"
            />
          </Link>
        </motion.div>
      </div>
    </section>
  );
}

function QuickPicks({ feed }: { feed: HomeFeed }) {
  const items = feed.collections.slice(0, 6);
  return (
    <ul className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-3">
      {items.map((p) => (
        <li key={p.id}>
          <Link
            href={`/playlist/${p.id}`}
            className="group flex h-14 items-center gap-3 overflow-hidden rounded-lg bg-white/[0.06] pr-3 transition-colors hover:bg-white/[0.12] sm:h-16"
          >
            <CoverImage
              src={p.coverUrl}
              alt=""
              className="h-full w-14 shrink-0 sm:w-16"
              rounded="sm"
            />
            <span className="line-clamp-2 text-[13px] font-semibold leading-tight sm:text-sm">
              {p.title}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** "Yangi kliplar" javoni (`GET /videos`); kliplar bo'lmasa yoki xato bo'lsa — ko'rsatilmaydi. */
function HomeVideos() {
  const t = useTranslations('home');
  const { data } = useQuery({
    queryKey: ['videos', 'home'],
    queryFn: () => api.videos.list({ limit: 12 }),
    staleTime: 5 * 60_000,
  });
  return data?.items.length ? (
    <VideoRow title={t('videos')} videos={data.items} id="home-videos" />
  ) : null;
}

export function HomeView({ greeting, heading }: { greeting: Greeting; heading: string }) {
  const t = useTranslations();
  const authed = useIsAuthed();
  const chartsOn = useFlag('listener.charts');
  const moodsOn = useFlag('listener.moods');
  const oqimOn = useFlag('listener.oqim');
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: qk.home, queryFn: api.home });

  return (
    <div className="space-y-10 px-4 pb-10 pt-2 md:space-y-12 md:px-6 lg:px-8">
      {/* Sahifa nomi: ko'rinadigan salomlashuv nom emas, ekran o'quvchi sahifa almashganda shuni aytadi. */}
      <h1 className="sr-only">{heading}</h1>
      {oqimOn ? (
        <OqimHero greeting={t(`greeting.${greeting}`)} />
      ) : (
        <p className="text-3xl font-extrabold tracking-tight md:text-4xl">
          {t(`greeting.${greeting}`)}
        </p>
      )}
      {isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : isLoading || !data ? (
        <>
          <div className="overflow-hidden rounded-3xl bg-surface">
            <HeroSkeleton />
          </div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skel key={i} className="h-16 rounded-lg" />
            ))}
          </div>
          <TrackListSkeleton rows={5} />
          <ShelfSkeleton />
        </>
      ) : !data.premiere &&
        !data.trending.length &&
        !data.newReleases.length &&
        !data.collections.length &&
        !data.popularArtists.length ? (
        <EmptyState
          icon={Music2}
          title={t('home.empty')}
          description={t('home.emptyHint')}
          action={{ label: t('nav.search'), href: '/search' }}
        />
      ) : (
        <>
          {data.premiere && <Premiere premiere={data.premiere} />}
          {authed && <QuickPicks feed={data} />}
          <PremieresShelf />
          <AdBanner />
          <RecommendationsSections />
          {data.trending.length > 0 && (
            <section aria-labelledby="trending">
              <SectionHeader
                title={t('home.trending')}
                href={chartsOn ? '/charts' : undefined}
                id="trending"
              />
              <div className="grid gap-x-8 xl:grid-cols-2">
                <TrackList
                  tracks={data.trending.slice(0, 5)}
                  source="recommendation"
                  showAlbum={false}
                  contextId="home-trending"
                  label={t('home.trending')}
                />
                <TrackList
                  tracks={data.trending.slice(5, 10)}
                  source="recommendation"
                  showAlbum={false}
                  contextId="home-trending-2"
                  label={t('home.trending')}
                  renderIndex={(_t, i) => i + 6}
                  className="max-xl:hidden"
                />
              </div>
            </section>
          )}
          {data.newReleases.length > 0 && (
            <Shelf title={t('home.newReleases')}>
              {data.newReleases.map((a, i) => (
                <ReleaseCard key={a.id} album={a} priority={i < 4} />
              ))}
            </Shelf>
          )}
          <HomeVideos />
          {data.collections.length > 0 && (
            <Shelf title={t('home.collections')}>
              {data.collections.map((p) => (
                <PlaylistCard key={p.id} playlist={p} />
              ))}
            </Shelf>
          )}
          {data.popularArtists.length > 0 && (
            <Shelf title={t('home.popularArtists')}>
              {data.popularArtists.map((a) => (
                <ArtistCard key={a.id} artist={a} />
              ))}
            </Shelf>
          )}
          {data.genres.length > 0 && (
            <section aria-labelledby="genres-home">
              <SectionHeader title={t('home.browseGenres')} href="/genres" id="genres-home" />
              <div
                className={cn(
                  'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5',
                )}
              >
                {data.genres.slice(0, 8).map((g) => (
                  <GenreTile key={g.id} genre={g} />
                ))}
              </div>
            </section>
          )}
          {moodsOn && <MoodsSection />}
        </>
      )}
    </div>
  );
}
