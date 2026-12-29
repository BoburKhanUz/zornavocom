'use client';

import { useQuery } from '@tanstack/react-query';
import { ListPlus, MicVocal, MoreHorizontal } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';
import { ReportButton } from '@/components/account/report-dialog';
import { ActionBar, DetailHero, Dot } from '@/components/detail/detail-hero';
import { TrackSupporterBadge } from '@/components/presale/supporter-badge';
import { usePageChrome } from '@/components/layout/page-chrome';
import { ShareButton } from '@/components/social/action-buttons';
import { WaveButton } from '@/components/oqim/wave';
import { LyricsView } from '@/components/player/lyrics-view';
import { TrackList } from '@/components/track/track-list';
import { MediaExtras } from '@/components/video/media-extras';
import { AiBadge, ExplicitBadge } from '@/components/ui/badges';
import { CoverImage } from '@/components/ui/cover-image';
import { HeartButton } from '@/components/ui/heart-button';
import { PlayButton } from '@/components/ui/play-button';
import { SectionHeader } from '@/components/ui/shelf';
import { HeroSkeleton, Skel } from '@/components/ui/skeletons';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Tabs, tabPanelProps } from '@/components/ui/tabs';
import { useDominantColor } from '@/hooks/use-dominant-color';
import { useLike } from '@/hooks/use-library';
import { api, isApiError } from '@/lib/api';
import type { TrackDetail } from '@/lib/api/schemas';
import { qk } from '@/lib/query-keys';
import { useFlag } from '@/lib/listener-config';
import { formatCompact, formatDate, formatDuration, yearOf } from '@/lib/utils/format';
import { getPlayerStore, usePlayer } from '@/stores/player-instance';
import { NotFoundState } from './not-found-state';
import { IconButton } from '@/components/ui/icon-button';
import { useContextMenu } from '@/stores/context-menu';
import { isAuthed } from '@/stores/auth';
import { useUi } from '@/stores/ui';

const CommentsPanel = dynamic(() =>
  import('@/components/social/comments-panel').then((x) => x.CommentsPanel),
);

function TrackActions({ track }: { track: TrackDetail }) {
  const t = useTranslations();
  const isCurrent = usePlayer((s) => s.queue[s.index]?.track.id === track.id);
  const playing = usePlayer((s) => s.queue[s.index]?.track.id === track.id && s.isPlaying);
  const buffering = usePlayer(
    (s) => s.queue[s.index]?.track.id === track.id && s.isBuffering && s.isPlaying,
  );
  const { liked, toggle } = useLike(track);
  const showMenu = useContextMenu((s) => s.show);
  return (
    <ActionBar>
      <PlayButton
        playing={playing}
        loading={buffering}
        size="lg"
        label={playing ? t('player.pause') : t('a11y.playTrack', { title: track.title })}
        onClick={() => {
          const p = getPlayerStore().getState();
          if (isCurrent) void p.togglePlay();
          else void p.playQueue([track, ...track.moreByArtist], 0, 'other', track.id);
        }}
      />
      <HeartButton liked={liked} onToggle={toggle} size="lg" />
      <WaveButton target={{ type: 'track', track }} />
      <IconButton
        label={t('menu.addToPlaylist')}
        size="lg"
        aria-haspopup="menu"
        onClick={(e) => {
          if (!isAuthed()) return useUi.getState().openLogin('generic');
          const r = e.currentTarget.getBoundingClientRect();
          showMenu(
            track,
            { x: r.left, y: r.bottom + 4 },
            { initialView: 'playlists' },
            e.currentTarget,
          );
        }}
      >
        <ListPlus className="size-5" aria-hidden />
      </IconButton>
      <ShareButton target={{ type: 'track', id: track.id, title: track.title }} />
      <IconButton
        label={t('menu.moreFor', { title: track.title })}
        size="lg"
        aria-haspopup="menu"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          showMenu(track, { x: r.left, y: r.bottom + 4 }, {}, e.currentTarget);
        }}
      >
        <MoreHorizontal className="size-5" aria-hidden />
      </IconButton>
      <ReportButton targetType="track" targetId={track.id} className="ml-auto" />
    </ActionBar>
  );
}

export function TrackView({ id }: { id: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const tabBase = useId();
  const [selectedTab, setTab] = useState<'lyrics' | 'credits' | 'comments'>('lyrics');
  const lyricsOn = useFlag('listener.lyrics');
  // `listener.lyrics` o'chiq bo'lsa matn yorlig'i yashiriladi — mualliflar ko'rsatiladi.
  const tab = !lyricsOn && selectedTab === 'lyrics' ? 'credits' : selectedTab;
  // `/track/<id>#comments` (bildirishnoma: izohga javob) — izohlar yorlig'i ochiladi.
  useEffect(() => {
    if (location.hash === '#comments') setTab('comments');
  }, []);
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: qk.track(id),
    queryFn: () => api.track(id),
  });
  const color = useDominantColor(data?.coverUrl);
  usePageChrome(data?.title, data ? color : null);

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
        <div className="space-y-4 px-4 py-6 md:px-6 lg:px-8">
          {[70, 55, 80, 45, 60].map((w) => (
            <Skel key={w} className="h-7" />
          ))}
        </div>
      </div>
    );

  const artist = data.artists[0];
  const playThis = () =>
    void getPlayerStore()
      .getState()
      .playQueue([data, ...data.moreByArtist], 0, 'other', data.id);
  return (
    <div>
      <DetailHero
        color={color}
        coverUrl={data.coverUrl}
        title={data.title}
        label={t('track.label')}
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
                {data.artists.map((a) => a.name).join(', ')}
              </Link>
            )}
            {data.album && (
              <>
                <Dot />
                <Link href={`/album/${data.album.id}`} className="hover:underline">
                  {data.album.title}
                </Link>
              </>
            )}
            <Dot />
            <span>{yearOf(data.releaseDate)}</span>
            <Dot />
            <span>{formatDuration(data.durationSec)}</span>
            <Dot />
            <span>{t('track.playsCount', { count: formatCompact(data.playCount, locale) })}</span>
            {data.explicit && <ExplicitBadge className="ml-1" />}
            {data.ai && <AiBadge className="ml-1" />}
            <TrackSupporterBadge trackId={data.id} />
          </>
        }
      />
      <TrackActions track={data} />

      <div className="grid gap-10 px-4 pb-10 md:px-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:px-8">
        <div className="min-w-0">
          <Tabs
            idBase={tabBase}
            label={data.title}
            value={tab}
            onChange={setTab}
            items={[
              ...(lyricsOn ? [{ value: 'lyrics' as const, label: t('track.lyrics') }] : []),
              { value: 'credits' as const, label: t('track.credits') },
              { value: 'comments' as const, label: t('social.comments') },
            ]}
          />
          {tab !== 'credits' && (
            <div {...tabPanelProps(tabBase, tab)} className="mt-6 outline-none">
              {tab === 'comments' ? (
                <CommentsPanel trackId={data.id} />
              ) : tab === 'lyrics' ? (
                data.lyrics ? (
                  <div
                    className="max-w-2xl rounded-2xl p-5 md:p-8"
                    style={{ background: `color-mix(in srgb, ${color} 30%, #121214)` }}
                  >
                    <LyricsView lyrics={data.lyrics} trackId={data.id} onPlayRequest={playThis} />
                  </div>
                ) : (
                  <EmptyState
                    icon={MicVocal}
                    title={t('track.noLyrics')}
                    description={t('track.noLyricsHint')}
                    className="max-w-2xl rounded-2xl bg-surface"
                  />
                )
              ) : null}
            </div>
          )}
          {/* Mualliflar doim HTML'da (yorliq tanlanmasa yashirin): qidiruv tizimlari ham o'qiydi. */}
          <div
            {...tabPanelProps(tabBase, 'credits')}
            hidden={tab !== 'credits'}
            className="mt-6 outline-none"
          >
            <dl className="max-w-2xl divide-y divide-white/[0.06] rounded-2xl bg-surface px-5">
              {data.credits.map((c, i) => (
                <div key={i} className="flex items-center justify-between gap-4 py-4">
                  <dt className="text-sm text-fg-2">{t(`track.role.${c.role}`)}</dt>
                  <dd className="truncate font-medium">{c.name}</dd>
                </div>
              ))}
              {data.genre && (
                <div className="flex items-center justify-between gap-4 py-4">
                  <dt className="text-sm text-fg-2">{t('track.genre')}</dt>
                  <dd>
                    <Link href={`/genre/${data.genre.id}`} className="font-medium hover:underline">
                      {data.genre.name}
                    </Link>
                  </dd>
                </div>
              )}
              <div className="flex items-center justify-between gap-4 py-4">
                <dt className="text-sm text-fg-2">{t('track.released')}</dt>
                <dd className="font-medium">{formatDate(data.releaseDate, locale)}</dd>
              </div>
            </dl>
          </div>
          <div className="mt-10 max-w-3xl">
            <MediaExtras kind="track" id={data.id} />
          </div>
        </div>

        {data.moreByArtist.length > 0 && artist && (
          <aside aria-labelledby="more-by">
            <SectionHeader title={t('track.moreBy', { artist: artist.name })} id="more-by" />
            <div className="-mx-2">
              <TrackList
                tracks={data.moreByArtist.slice(0, 6)}
                source="artist"
                showAlbum={false}
                showIndex={false}
                contextId={`more-${data.id}`}
              />
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
