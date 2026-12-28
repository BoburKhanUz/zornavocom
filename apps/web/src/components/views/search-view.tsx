'use client';

import { useQuery } from '@tanstack/react-query';
import { Clock, Loader2, Search, SearchX, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import {
  AlbumCard,
  ArtistCard,
  GenreTile,
  PlaylistCard,
  ReleaseCard,
} from '@/components/cards/catalog-cards';
import { useSearch } from '@/components/search/use-search';
import { TrackList } from '@/components/track/track-list';
import { AiBadge, VerifiedBadge } from '@/components/ui/badges';
import { CoverImage } from '@/components/ui/cover-image';
import { PlayButton } from '@/components/ui/play-button';
import { SectionHeader, Shelf } from '@/components/ui/shelf';
import { ShelfSkeleton, Skel, TrackListSkeleton } from '@/components/ui/skeletons';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Tabs, tabPanelProps } from '@/components/ui/tabs';
import { useVisibleTracks } from '@/hooks/use-visible-tracks';
import { api } from '@/lib/api';
import type { SearchResult } from '@/lib/api/schemas';
import { qk } from '@/lib/query-keys';
import { suggestRecent } from '@/lib/search/search';
import { getPlayerStore } from '@/stores/player-instance';
import { useSettings } from '@/stores/settings';
import { usePlayContext } from '@/components/cards/use-play-context';
import { VideoCard, VideoRow } from '@/components/video/video-card';

type Tab = 'all' | 'tracks' | 'artists' | 'albums' | 'playlists' | 'videos';
const videoGrid = '-mx-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4';
const grid =
  '-mx-2 grid grid-cols-2 gap-1 sm:-mx-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6';

function TopResult({ result }: { result: SearchResult }) {
  const t = useTranslations();
  const artist = result.artists[0];
  const track = result.tracks[0];
  const { playing, loading, toggle } = usePlayContext(
    artist?.id ?? 'none',
    'search',
    async () => (artist ? (await api.artist(artist.id)).topTracks : []),
    qk.artist(artist?.id ?? 'none'),
  );
  if (!artist && !track) return null;
  const isArtist = Boolean(artist);
  const href = isArtist ? `/artist/${artist!.id}` : `/track/${track!.id}`;
  return (
    <div className="group relative rounded-xl bg-white/[0.04] p-5 transition-colors hover:bg-white/[0.08]">
      <CoverImage
        src={isArtist ? artist!.avatarUrl : track!.coverUrl}
        alt=""
        rounded={isArtist ? 'full' : 'md'}
        kind={isArtist ? 'artist' : 'cover'}
        className="size-24 shadow-xl"
      />
      <Link
        href={href}
        className="mt-5 flex items-center gap-2 text-3xl font-extrabold tracking-tight after:absolute after:inset-0 after:rounded-xl"
      >
        <span className="truncate">{isArtist ? artist!.name : track!.title}</span>
        {isArtist && artist!.verified && <VerifiedBadge />}
        {(isArtist ? artist!.ai : track!.ai) && (
          <AiBadge kind={isArtist ? 'artist' : 'track'} className="h-5 text-xs" />
        )}
      </Link>
      <span className="mt-2 inline-block rounded-full bg-black/40 px-3 py-1 text-xs font-bold">
        {isArtist ? t('artist.label') : t('track.label')}
      </span>
      <div className="absolute bottom-5 right-5 z-10 transition-all md:translate-y-2 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100 md:group-focus-within:translate-y-0 md:group-focus-within:opacity-100">
        <PlayButton
          playing={playing}
          loading={loading}
          label={t('a11y.playCollection', { title: isArtist ? artist!.name : track!.title })}
          onClick={() =>
            isArtist ? void toggle() : void getPlayerStore().getState().playTrack(track!, 'search')
          }
        />
      </div>
    </div>
  );
}

function Browse() {
  const t = useTranslations();
  const recent = useSettings((s) => s.recentSearches);
  const { removeRecentSearch, clearRecentSearches } = useSettings.getState();
  const router = useRouter();
  const { data, isLoading } = useQuery({ queryKey: qk.genres, queryFn: api.genres });
  return (
    <div className="space-y-10">
      {recent.length > 0 && (
        <section aria-labelledby="recent">
          <SectionHeader
            title={t('search.recent')}
            id="recent"
            actions={
              <button
                type="button"
                onClick={clearRecentSearches}
                className="rounded-full px-2 py-1 text-xs font-bold uppercase tracking-wider text-fg-2 hover:text-fg"
              >
                {t('search.clearRecent')}
              </button>
            }
          />
          <ul className="flex flex-wrap gap-2">
            {recent.map((q) => (
              <li key={q} className="flex items-center rounded-full bg-white/[0.07] pl-4 text-sm">
                <button
                  type="button"
                  onClick={() => router.replace(`/search?q=${encodeURIComponent(q)}`)}
                  className="py-2 font-medium hover:underline"
                >
                  {q}
                </button>
                <button
                  type="button"
                  onClick={() => removeRecentSearch(q)}
                  aria-label={t('search.removeRecent', { query: q })}
                  className="ml-1 inline-flex size-9 items-center justify-center rounded-full text-fg-3 hover:text-fg"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="browse">
        <SectionHeader title={t('search.browse')} id="browse" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
          {isLoading
            ? Array.from({ length: 8 }, (_, i) => (
                <Skel key={i} className="aspect-[16/10] rounded-xl" />
              ))
            : data?.map((g) => <GenreTile key={g.id} genre={g} />)}
        </div>
      </section>
    </div>
  );
}

export function SearchView() {
  const t = useTranslations();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const initial = params.get('q') ?? '';
  const [query, setQuery] = useState(initial);
  const [tab, setTab] = useState<Tab>('all');
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const { data, isError, refetch, pending, debouncedQuery } = useSearch(query, 20);
  const tracks = useVisibleTracks(data?.tracks);
  const addRecent = useSettings((s) => s.addRecentSearch);
  const past = suggestRecent(
    query,
    useSettings((s) => s.recentSearches),
  );

  // URL bilan sinxron (orqaga tugmasi ishlashi uchun replace)
  useEffect(() => {
    const q = debouncedQuery;
    if ((params.get('q') ?? '') === q) return;
    router.replace(q ? `${pathname}?q=${encodeURIComponent(q)}` : pathname, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery]);
  useEffect(() => {
    const q = params.get('q') ?? '';
    if (q !== query.trim()) setQuery(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  useEffect(() => {
    if (debouncedQuery.length < 2) return;
    const id = setTimeout(() => addRecent(debouncedQuery), 1500);
    return () => clearTimeout(id);
  }, [debouncedQuery, addRecent]);

  const hasQuery = query.trim().length > 0;
  const empty =
    data &&
    debouncedQuery &&
    !tracks.length &&
    !data.artists.length &&
    !data.albums.length &&
    !data.playlists.length &&
    !data.videos.length;

  return (
    <div className="px-4 pb-10 pt-2 md:px-6 lg:px-8">
      <h1 className="sr-only">{t('search.title')}</h1>
      <div className="sticky top-[var(--header-h)] z-10 -mx-4 bg-bg/90 px-4 pb-4 pt-1 backdrop-blur-xl md:static md:mx-0 md:bg-transparent md:px-0 md:backdrop-blur-none">
        <label htmlFor={inputId} className="sr-only">
          {t('search.label')}
        </label>
        <div className="relative max-w-2xl">
          {pending && hasQuery ? (
            <Loader2
              className="absolute left-4 top-1/2 size-5 -translate-y-1/2 animate-spin text-fg-3"
              aria-hidden
            />
          ) : (
            <Search
              className="absolute left-4 top-1/2 size-5 -translate-y-1/2 text-fg-3"
              aria-hidden
            />
          )}
          <input
            ref={inputRef}
            id={inputId}
            type="search"
            autoFocus={!initial}
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && query.trim() && addRecent(query.trim())}
            placeholder={t('search.placeholder')}
            className="h-12 w-full rounded-full border border-white/10 bg-white/[0.07] pl-12 pr-12 text-base text-fg outline-none transition placeholder:text-fg-3 focus:border-white/30 focus:bg-white/[0.1] focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label={t('common.close')}
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="absolute right-1.5 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-fg-2 hover:text-fg"
            >
              <X className="size-5" aria-hidden />
            </button>
          )}
        </div>
        {past.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label={t('search.recent')}>
            {past.map((r) => (
              <li key={r} className="max-w-full">
                <button
                  type="button"
                  onClick={() => setQuery(r)}
                  className="flex min-h-11 max-w-full items-center gap-2 rounded-full bg-white/[0.07] px-4 text-sm font-medium hover:bg-white/[0.12]"
                >
                  <Clock className="size-4 shrink-0 text-fg-3" aria-hidden />
                  <span className="truncate">{r}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {hasQuery && data && !empty && (
          <Tabs
            idBase="search"
            className="mt-4"
            label={t('search.title')}
            value={tab}
            onChange={setTab}
            items={[
              { value: 'all', label: t('search.all') },
              { value: 'tracks', label: t('search.tracks') },
              { value: 'artists', label: t('search.artists') },
              { value: 'albums', label: t('search.albums') },
              { value: 'playlists', label: t('search.playlists') },
              { value: 'videos', label: t('search.videos') },
            ]}
          />
        )}
      </div>

      <div aria-live="polite" className="sr-only">
        {data && debouncedQuery
          ? t('search.resultsCount', {
              count:
                tracks.length +
                data.artists.length +
                data.albums.length +
                data.playlists.length +
                data.videos.length,
            })
          : ''}
      </div>

      {!hasQuery ? (
        <Browse />
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : !data ? (
        <div className="space-y-8">
          <TrackListSkeleton rows={4} />
          <ShelfSkeleton round />
        </div>
      ) : empty ? (
        <EmptyState
          icon={SearchX}
          title={t('search.noResults', { query: debouncedQuery })}
          description={t('search.noResultsHint')}
          className="py-20"
        />
      ) : (
        <div {...tabPanelProps('search', tab)} className="space-y-10 outline-none">
          {tab === 'all' && (
            <>
              <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                <section aria-labelledby="top-result">
                  <SectionHeader title={t('search.topResult')} id="top-result" />
                  <TopResult result={data} />
                </section>
                {tracks.length > 0 && (
                  <section aria-labelledby="songs" className="min-w-0">
                    <SectionHeader title={t('search.tracks')} id="songs" />
                    <div className="-mx-2">
                      <TrackList
                        tracks={tracks.slice(0, 4)}
                        source="search"
                        showAlbum={false}
                        showIndex={false}
                        label={t('search.tracks')}
                      />
                    </div>
                  </section>
                )}
              </div>
              {data.artists.length > 0 && (
                <Shelf title={t('search.artists')}>
                  {data.artists.map((a) => (
                    <ArtistCard key={a.id} artist={a} />
                  ))}
                </Shelf>
              )}
              {data.albums.length > 0 && (
                <Shelf title={t('search.albums')}>
                  {data.albums.map((a) => (
                    <ReleaseCard key={a.id} album={a} />
                  ))}
                </Shelf>
              )}
              {data.playlists.length > 0 && (
                <Shelf title={t('search.playlists')}>
                  {data.playlists.map((p) => (
                    <PlaylistCard key={p.id} playlist={p} />
                  ))}
                </Shelf>
              )}
              <VideoRow title={t('search.videos')} videos={data.videos} id="search-videos" />
            </>
          )}
          {tab === 'tracks' &&
            (tracks.length ? (
              <div className="-mx-2">
                <TrackList tracks={tracks} source="search" showHeader label={t('search.tracks')} />
              </div>
            ) : (
              <EmptyState icon={SearchX} title={t('search.noResults', { query: debouncedQuery })} />
            ))}
          {tab === 'artists' &&
            (data.artists.length ? (
              <div className={grid} role="list">
                {data.artists.map((a) => (
                  <ArtistCard key={a.id} artist={a} />
                ))}
              </div>
            ) : (
              <EmptyState icon={SearchX} title={t('search.noResults', { query: debouncedQuery })} />
            ))}
          {tab === 'albums' &&
            (data.albums.length ? (
              <div className={grid} role="list">
                {data.albums.map((a) => (
                  <AlbumCard key={a.id} album={a} showYear={false} />
                ))}
              </div>
            ) : (
              <EmptyState icon={SearchX} title={t('search.noResults', { query: debouncedQuery })} />
            ))}
          {tab === 'videos' &&
            (data.videos.length ? (
              <div className={videoGrid} role="list" aria-label={t('search.videos')}>
                {data.videos.map((v, i) => (
                  <VideoCard key={v.id} video={v} priority={i < 3} />
                ))}
              </div>
            ) : (
              <EmptyState icon={SearchX} title={t('search.noResults', { query: debouncedQuery })} />
            ))}
          {tab === 'playlists' &&
            (data.playlists.length ? (
              <div className={grid} role="list">
                {data.playlists.map((p) => (
                  <PlaylistCard key={p.id} playlist={p} />
                ))}
              </div>
            ) : (
              <EmptyState icon={SearchX} title={t('search.noResults', { query: debouncedQuery })} />
            ))}
        </div>
      )}
    </div>
  );
}
