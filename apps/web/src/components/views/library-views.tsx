'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Heart, Library, ListMusic, Mic2, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { ArtistCard, PlaylistCard } from '@/components/cards/catalog-cards';
import { usePlayContext } from '@/components/cards/use-play-context';
import { ActionBar } from '@/components/detail/detail-hero';
import { usePageChrome } from '@/components/layout/page-chrome';
import { TrackList } from '@/components/track/track-list';
import { ShuffleOnlyHint } from '@/components/premium/shuffle-only-hint';
import { Button } from '@/components/ui/button';
import { PlayButton } from '@/components/ui/play-button';
import { CardSkeleton, TrackListSkeleton } from '@/components/ui/skeletons';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { FollowedUsersPanel, SavedAlbumsPanel } from '@/components/social/views';
import { Tabs, tabPanelProps } from '@/components/ui/tabs';
import { useFollowedArtists, useLikedTracks, useMyPlaylists } from '@/hooks/use-library';
import { api } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';

function AuthGate({ children }: { children: ReactNode }) {
  const t = useTranslations();
  const status = useAuth((s) => s.status);
  if (status === 'unknown') return <TrackListSkeleton rows={6} />;
  if (status === 'anonymous')
    return (
      <EmptyState
        icon={Library}
        title={t('library.loginTitle')}
        description={t('library.loginHint')}
        action={{ label: t('header.login'), onClick: () => useUi.getState().openLogin('library') }}
        className="py-24"
      />
    );
  return <>{children}</>;
}

const grid = 'grid grid-cols-2 gap-1 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6';

function LikedTile({ count }: { count: number }) {
  const t = useTranslations();
  return (
    // role="list" ichida — listitem (axe aria-required-children)
    <Link
      href="/library/liked"
      role="listitem"
      className="group relative col-span-2 flex min-h-48 flex-col justify-end overflow-hidden rounded-xl bg-gradient-to-br from-accent via-amber-500 to-orange-700 p-5 text-on-accent transition-transform hover:scale-[1.01] m-2 sm:m-3"
    >
      <Heart className="absolute right-5 top-5 size-10 fill-current opacity-90" aria-hidden />
      <span className="text-3xl font-black tracking-tight">{t('library.liked')}</span>
      <span className="mt-1 text-sm font-semibold opacity-80">{t('common.tracks', { count })}</span>
    </Link>
  );
}

export function LibraryView() {
  const t = useTranslations();
  const [tab, setTab] = useState<'playlists' | 'artists' | 'albums' | 'people'>('playlists');
  const playlists = useMyPlaylists();
  const liked = useLikedTracks();
  const artists = useFollowedArtists();
  const openCreate = useUi((s) => s.openCreatePlaylist);
  usePageChrome(t('library.title'));
  return (
    <div className="px-4 pb-10 pt-2 md:px-6 lg:px-8">
      <div className="mb-5 flex items-center justify-between gap-4">
        <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">{t('library.title')}</h1>
        <AuthGateButton>
          <Button variant="outline" size="sm" onClick={() => openCreate()}>
            <Plus className="size-4" aria-hidden />
            {t('nav.createPlaylist')}
          </Button>
        </AuthGateButton>
      </div>
      <AuthGate>
        <Tabs
          idBase="lib"
          label={t('library.title')}
          value={tab}
          onChange={setTab}
          items={[
            { value: 'playlists', label: t('library.playlists') },
            { value: 'artists', label: t('library.artists') },
            { value: 'albums', label: t('social.albums') },
            { value: 'people', label: t('social.people') },
          ]}
        />
        <div {...tabPanelProps('lib', tab)} className="-mx-2 mt-4 outline-none sm:-mx-3">
          {tab === 'albums' ? (
            <SavedAlbumsPanel />
          ) : tab === 'people' ? (
            <FollowedUsersPanel />
          ) : tab === 'playlists' ? (
            playlists.isLoading ? (
              <div className={grid}>
                {Array.from({ length: 6 }, (_, i) => (
                  <CardSkeleton key={i} />
                ))}
              </div>
            ) : playlists.isError ? (
              <ErrorState onRetry={() => void playlists.refetch()} />
            ) : (
              <div className={grid} role="list">
                <LikedTile count={liked.data?.length ?? 0} />
                {playlists.data?.map((p) => (
                  <PlaylistCard key={p.id} playlist={p} />
                ))}
                {playlists.data?.length === 0 && (
                  <div role="listitem" className="col-span-full">
                    <EmptyState
                      icon={ListMusic}
                      title={t('library.emptyPlaylists')}
                      description={t('library.emptyPlaylistsHint')}
                      action={{ label: t('nav.createPlaylist'), onClick: () => openCreate() }}
                    />
                  </div>
                )}
              </div>
            )
          ) : artists.isLoading ? (
            <div className={grid}>
              {Array.from({ length: 6 }, (_, i) => (
                <CardSkeleton key={i} round />
              ))}
            </div>
          ) : artists.data?.length ? (
            <div className={grid} role="list">
              {artists.data.map((a) => (
                <ArtistCard key={a.id} artist={a} />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Mic2}
              title={t('library.emptyArtists')}
              description={t('library.emptyArtistsHint')}
              action={{ label: t('library.discover'), href: '/' }}
            />
          )}
        </div>
      </AuthGate>
    </div>
  );
}

function AuthGateButton({ children }: { children: ReactNode }) {
  const authed = useAuth((s) => s.status === 'authenticated');
  return authed ? <>{children}</> : null;
}

function CollectionHeader({
  icon,
  title,
  subtitle,
  gradient,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  gradient: string;
}) {
  // `isolate` yo'q: fon (-z-10) hero'dan pastga cho'ziladi va ActionBar'ni yopmasligi kerak (DetailHero kabi).
  return (
    <div className="relative">
      <div
        aria-hidden
        className="absolute inset-x-0 -top-[var(--header-h)] -z-10 h-[calc(100%+var(--header-h)+200px)]"
        style={{ background: gradient }}
      />
      <div className="flex flex-col items-center gap-5 px-4 pb-6 pt-4 text-center sm:flex-row sm:items-end sm:text-left md:px-6 md:pt-8 lg:px-8">
        <div className="flex size-40 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-orange-700 shadow-[0_24px_60px_-12px_rgb(0_0_0/0.7)] sm:size-48 md:size-56">
          {icon}
        </div>
        <div className="min-w-0">
          <h1 className="text-4xl font-black tracking-tight text-white sm:text-5xl lg:text-6xl">
            {title}
          </h1>
          <p className="mt-3 text-sm text-white/80">{subtitle}</p>
        </div>
      </div>
    </div>
  );
}

export function LikedView() {
  const t = useTranslations();
  const { data, isLoading, isError, refetch } = useLikedTracks();
  usePageChrome(t('library.liked'), '#92400e');
  const { playing, loading, toggle } = usePlayContext(
    'liked',
    'library',
    async () => data ?? (await api.library.likedTracks()),
    qk.liked,
  );
  return (
    <div>
      <CollectionHeader
        icon={<Heart className="size-16 fill-on-accent text-on-accent" aria-hidden />}
        title={t('library.liked')}
        subtitle={
          data
            ? `${t('library.likedSubtitle')} • ${t('common.tracks', { count: data.length })}`
            : t('library.likedSubtitle')
        }
        gradient="linear-gradient(180deg, #92400e 0%, color-mix(in srgb, #92400e 40%, #09090b) 55%, #09090b 100%)"
      />
      <AuthGate>
        {data && data.length > 0 && (
          <ActionBar>
            <PlayButton
              playing={playing}
              loading={loading}
              onClick={() => void toggle()}
              label={
                playing
                  ? t('player.pause')
                  : t('a11y.playCollection', { title: t('library.liked') })
              }
              size="lg"
            />
          </ActionBar>
        )}
        <div className="px-2 pb-10 md:px-4 lg:px-6">
          {isLoading ? (
            <TrackListSkeleton rows={8} />
          ) : isError ? (
            <ErrorState onRetry={() => void refetch()} />
          ) : !data?.length ? (
            <EmptyState
              icon={Heart}
              title={t('library.emptyLiked')}
              description={t('library.emptyLikedHint')}
              action={{ label: t('library.discover'), href: '/' }}
            />
          ) : (
            <>
              <ShuffleOnlyHint className="mx-1 mb-3" />
              <TrackList
                tracks={data}
                source="library"
                contextId="liked"
                showHeader
                label={t('library.liked')}
              />
            </>
          )}
        </div>
      </AuthGate>
    </div>
  );
}

export function HistoryView() {
  const t = useTranslations();
  const authed = useAuth((s) => s.status === 'authenticated');
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: qk.history,
    queryFn: api.library.history,
    enabled: authed,
  });
  const qc = useQueryClient();
  // L8: `DELETE /me/history` — server tarixini barcha qurilmalarda tozalaydi.
  const clear = useMutation({
    mutationFn: () => api.listener.clearHistory(),
    onSuccess: () => {
      qc.setQueryData(qk.history, []);
      toast({ message: t('listener.history.cleared') });
    },
    onError: () => toast({ message: t('listener.history.clearFailed'), tone: 'error' }),
  });
  usePageChrome(t('library.history'));
  return (
    <div className="px-4 pb-10 pt-2 md:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">
          {t('library.history')}
        </h1>
        {authed && Boolean(data?.length) && (
          <Button
            variant="ghost"
            size="sm"
            loading={clear.isPending}
            onClick={() => window.confirm(t('listener.history.clearConfirm')) && clear.mutate()}
          >
            <Trash2 className="size-4" aria-hidden />
            {t('listener.history.clear')}
          </Button>
        )}
      </div>
      <AuthGate>
        {isLoading ? (
          <TrackListSkeleton rows={8} />
        ) : isError ? (
          <ErrorState onRetry={() => void refetch()} />
        ) : !data?.length ? (
          <EmptyState
            icon={Clock}
            title={t('library.emptyHistory')}
            description={t('library.emptyHistoryHint')}
            action={{ label: t('library.discover'), href: '/' }}
          />
        ) : (
          <div className="-mx-2">
            <TrackList
              tracks={data.map((h) => h.track)}
              source="library"
              contextId="history"
              showIndex={false}
              label={t('library.history')}
            />
          </div>
        )}
      </AuthGate>
    </div>
  );
}
