'use client';

import { usernamePath, type PublicUserProfile } from '@zornavo/shared';
import { personalRecsOn } from '@/components/settings/privacy-section';
import { useAuth } from '@/stores/auth';
import { ProfileSupporterBadges } from '@/components/presale/supporter-badge';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Disc3, Link2Off, ListMusic, Sparkles, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { AlbumCard, GenreTile, PlaylistCard, ReleaseCard } from '@/components/cards/catalog-cards';
import { usePlayContext } from '@/components/cards/use-play-context';
import { ReportButton } from '@/components/account/report-dialog';
import { ActionBar, DetailHero, Dot } from '@/components/detail/detail-hero';
import { usePageChrome } from '@/components/layout/page-chrome';
import { TrackList } from '@/components/track/track-list';
import { buttonClass } from '@/components/ui/button';
import { CoverImage } from '@/components/ui/cover-image';
import { PlayButton } from '@/components/ui/play-button';
import { SectionHeader, Shelf } from '@/components/ui/shelf';
import { CardSkeleton, HeroSkeleton, Skel, TrackListSkeleton } from '@/components/ui/skeletons';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { NotFoundState } from '@/components/views/not-found-state';
import { useIsAuthed } from '@/hooks/use-library';
import { useFollowUser, useSavedAlbums } from '@/hooks/use-social';
import { api, isApiError } from '@/lib/api';
import { sk } from '@/lib/social-keys';
import { cn } from '@/lib/utils/cn';
import { formatDate } from '@/lib/utils/format';
import { ShareButton, ToggleChip } from './action-buttons';

const grid = 'grid grid-cols-2 gap-1 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6';

// ---------- Bosh sahifa: shaxsiy tavsiyalar va kayfiyatlar ----------

function DiscoverWeeklyCard() {
  const t = useTranslations('social');
  return (
    <Link
      href="/discover-weekly"
      className="group relative isolate flex min-h-36 items-center gap-5 overflow-hidden rounded-2xl border border-white/[0.06] p-5 transition-transform hover:scale-[1.005] sm:p-6"
    >
      <span
        aria-hidden
        className="absolute inset-0 -z-10 bg-[radial-gradient(80%_120%_at_100%_0%,rgb(250_204_21/0.35),transparent_60%),linear-gradient(120deg,#1e1b4b,#09090b_70%)]"
      />
      <span className="flex size-20 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent shadow-glow sm:size-24">
        <Sparkles className="size-9" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-xl font-extrabold tracking-tight sm:text-2xl">
          {t('discoverWeekly')}
        </span>
        <span className="mt-1 block text-sm text-fg-2">{t('discoverWeeklyHint')}</span>
        <span className={buttonClass({ variant: 'secondary', size: 'sm', className: 'mt-3' })}>
          {t('discoverWeeklyOpen')}
        </span>
      </span>
    </Link>
  );
}

export function MoodsSection() {
  const t = useTranslations('social');
  const { data } = useQuery({ queryKey: sk.moods, queryFn: api.social.moods, staleTime: 3600_000 });
  if (!data?.length) return null;
  return (
    <section aria-labelledby="moods-home">
      <SectionHeader title={t('moods')} id="moods-home" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
        {data.slice(0, 12).map((m) => (
          <GenreTile key={m.id} genre={m} href={`/mood/${m.id}`} className="aspect-[16/9]" />
        ))}
      </div>
    </section>
  );
}

/** Kirgan foydalanuvchi uchun: "Siz uchun", Haftalik kashfiyot, "… tinglaganingiz uchun", obunalardan yangi relizlar. */
export function RecommendationsSections() {
  const t = useTranslations('social');
  const authed = useIsAuthed();
  const { data, isLoading } = useQuery({
    queryKey: sk.recommendations,
    queryFn: api.social.recommendations,
    enabled: authed,
    staleTime: 5 * 60_000,
  });
  if (!authed) return null;
  if (isLoading)
    return (
      <section aria-busy>
        <Skel className="mb-4 h-7 w-40" />
        <TrackListSkeleton rows={4} />
      </section>
    );
  if (!data) return null;
  const because = data.becauseYouListened.find((b) => b.tracks.length > 0);
  return (
    <>
      {data.forYou.length > 0 && (
        <section aria-labelledby="made-for-you">
          <SectionHeader title={t('madeForYou')} id="made-for-you" />
          <div className="grid gap-x-8 xl:grid-cols-2">
            <TrackList
              tracks={data.forYou.slice(0, 5)}
              source="recommendation"
              showAlbum={false}
              contextId="home-for-you"
              label={t('madeForYou')}
            />
            <TrackList
              tracks={data.forYou.slice(5, 10)}
              source="recommendation"
              showAlbum={false}
              contextId="home-for-you-2"
              label={t('madeForYou')}
              renderIndex={(_t, i) => i + 6}
              className="max-xl:hidden"
            />
          </div>
        </section>
      )}
      {/* Shaxsiy tavsiyalar o'chirilgan — "siz uchun tanlangan" karta ko'rsatilmaydi */}
      {data.personalized && <DiscoverWeeklyCard />}
      {because && (
        <section aria-labelledby="because">
          <SectionHeader
            title={t('becauseYouListened', { title: because.seed.title })}
            id="because"
          />
          <TrackList
            tracks={because.tracks.slice(0, 5)}
            source="recommendation"
            showAlbum={false}
            contextId={`because-${because.seed.id}`}
            label={because.seed.title}
          />
        </section>
      )}
      {data.newFromFollowed.length > 0 && (
        <Shelf title={t('newFromFollowed')}>
          {data.newFromFollowed.map((a) => (
            <ReleaseCard key={a.id} album={a} />
          ))}
        </Shelf>
      )}
    </>
  );
}

// ---------- Haftalik kashfiyot ----------

export function DiscoverWeeklyView() {
  const t = useTranslations();
  const authed = useIsAuthed();
  const personal = useAuth((s) => personalRecsOn(s.user));
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: sk.discoverWeekly,
    queryFn: api.social.discoverWeekly,
    enabled: authed,
  });
  usePageChrome(t('social.discoverWeekly'), '#1e1b4b');
  const { playing, loading, toggle } = usePlayContext(
    'discover-weekly',
    'recommendation',
    async () => data?.tracks ?? (await api.social.discoverWeekly()).tracks,
    sk.discoverWeekly,
  );
  if (!authed)
    return (
      <EmptyState
        icon={Sparkles}
        title={t('social.discoverWeekly')}
        description={t('social.discoverWeeklyHint')}
        className="py-24"
      />
    );
  if (isError) return <ErrorState onRetry={() => void refetch()} />;
  if (isLoading || !data) return <HeroSkeleton />;
  return (
    <div>
      <DetailHero
        color="#1e1b4b"
        coverUrl={data.coverUrl}
        title={data.title}
        label={personal ? t('social.madeForYou') : undefined}
        description={data.description}
        meta={<span>{t('common.tracks', { count: data.tracks.length })}</span>}
      />
      <ActionBar>
        <PlayButton
          playing={playing}
          loading={loading}
          size="lg"
          onClick={() => void toggle()}
          label={playing ? t('player.pause') : t('a11y.playCollection', { title: data.title })}
        />
      </ActionBar>
      <div className="px-2 pb-10 md:px-4 lg:px-6">
        <TrackList
          tracks={data.tracks}
          source="recommendation"
          contextId="discover-weekly"
          showHeader
          label={data.title}
        />
      </div>
    </div>
  );
}

// ---------- Kayfiyat sahifasi ----------

export function MoodView({ id }: { id: string }) {
  const t = useTranslations();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: sk.mood(id),
    queryFn: () => api.social.mood(id),
  });
  usePageChrome(data?.name, data?.colors[1]);
  const { playing, loading, toggle } = usePlayContext(
    `mood-${id}`,
    'other',
    async () => data?.tracks ?? (await api.social.mood(id)).tracks,
    sk.mood(id),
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
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-white/80">
            {t('social.moodLabel')}
          </p>
          {data ? (
            <h1 className="mt-2 text-5xl font-black tracking-tight text-white md:text-7xl">
              {data.name}
            </h1>
          ) : (
            <Skel className="mt-2 h-14 w-64" />
          )}
        </div>
      </div>
      <ActionBar>
        <PlayButton
          playing={playing}
          loading={loading}
          size="lg"
          onClick={() => void toggle()}
          label={t('a11y.playCollection', { title: data?.name ?? '' })}
        />
      </ActionBar>
      <div className="space-y-10 px-4 pb-10 md:px-6 lg:px-8">
        <div className="-mx-2">
          {isLoading || !data ? (
            <TrackListSkeleton rows={6} />
          ) : (
            <TrackList
              tracks={data.tracks}
              source="other"
              contextId={`mood-${id}`}
              showPlays
              label={data.name}
            />
          )}
        </div>
        {data && data.playlists.length > 0 && (
          <Shelf title={t('social.moodPlaylists')}>
            {data.playlists.map((p) => (
              <PlaylistCard key={p.id} playlist={p} />
            ))}
          </Shelf>
        )}
      </div>
    </div>
  );
}

// ---------- Ommaviy profil ----------

function FollowUserButton({ profile }: { profile: PublicUserProfile }) {
  const t = useTranslations('social');
  const { following, toggle, pending } = useFollowUser(profile);
  return (
    <ToggleChip
      active={following}
      onClick={toggle}
      busy={pending}
      label={t('follow')}
      activeLabel={t('following')}
    />
  );
}

/**
 * `/u/<username>`: nom bo'yicha profil. Eski nom (yo'naltirish oynasi ichida) — manzil joriy nomga almashtiriladi.
 * Profil `sk.user(id)` keshiga yoziladi, shuning uchun {@link UserProfileView} qayta so'ramaydi.
 */
export function UsernameProfileView({ username }: { username: string }) {
  const qc = useQueryClient();
  const router = useRouter();
  const profile = useQuery({
    queryKey: ['users', 'by-username', username.toLowerCase()],
    queryFn: () => api.usernames.profile(username),
    retry: false,
  });
  const data = profile.data;
  useEffect(() => {
    if (!data) return;
    const { redirected: _redirected, ...rest } = data;
    qc.setQueryData(sk.user(data.id), rest);
    if (data.username && (data.redirected || data.username !== username))
      router.replace(usernamePath(data.username));
  }, [data, qc, router, username]);
  if (profile.isError)
    return isApiError(profile.error) && profile.error.statusCode === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState onRetry={() => void profile.refetch()} />
    );
  if (!data) return <HeroSkeleton />;
  return <UserProfileView id={data.id} />;
}

export function UserProfileView({ id }: { id: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const profile = useQuery({ queryKey: sk.user(id), queryFn: () => api.social.user(id) });
  const playlists = useQuery({
    queryKey: sk.userPlaylists(id),
    queryFn: () => api.social.userPlaylists(id),
    enabled: profile.isSuccess,
  });
  usePageChrome(profile.data?.displayName, '#3f3f46');
  if (profile.isError)
    return isApiError(profile.error) && profile.error.statusCode === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState onRetry={() => void profile.refetch()} />
    );
  if (profile.isLoading || !profile.data) return <HeroSkeleton />;
  const p = profile.data;
  return (
    <div>
      <DetailHero
        color="#3f3f46"
        coverUrl={p.avatarUrl}
        round
        title={p.displayName}
        label={t('social.profileLabel')}
        meta={
          <>
            {p.username && (
              <>
                <span dir="ltr" data-testid="profile-username">
                  @{p.username}
                </span>
                <Dot />
              </>
            )}
            <span>{t('social.followers', { count: p.followerCount })}</span>
            <Dot />
            <span>{t('social.followingCount', { count: p.followingCount })}</span>
            <Dot />
            <span>{t('social.publicPlaylistsCount', { count: p.publicPlaylistCount })}</span>
            <Dot />
            <span>
              {t('social.memberSince', {
                date: formatDate(`${p.memberSince}-01`, locale, { month: 'long', year: 'numeric' }),
              })}
            </span>
          </>
        }
      />
      <ActionBar>
        {p.isSelf ? (
          <Link href="/settings/profile" className={buttonClass({ variant: 'secondary' })}>
            {t('account.profile.edit')}
          </Link>
        ) : (
          <FollowUserButton profile={p} />
        )}
        <ShareButton target={{ type: 'user', id: p.id, title: p.displayName }} />
        {!p.isSelf && <ReportButton targetType="user" targetId={p.id} className="ml-auto" />}
      </ActionBar>
      <div className="px-4 pb-10 md:px-6 lg:px-8">
        <ProfileSupporterBadges userId={p.id} />
        <SectionHeader title={t('social.publicPlaylists')} id="user-playlists" />
        <div className="-mx-2 sm:-mx-3">
          {playlists.isLoading ? (
            <div className={grid}>
              {Array.from({ length: 4 }, (_, i) => (
                <CardSkeleton key={i} />
              ))}
            </div>
          ) : playlists.data?.length ? (
            <div className={grid} role="list">
              {playlists.data.map((pl) => (
                <PlaylistCard key={pl.id} playlist={pl} />
              ))}
            </div>
          ) : (
            <EmptyState icon={ListMusic} title={t('social.noPublicPlaylists')} />
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Kutubxona: saqlangan albomlar va obunalar ----------

export function SavedAlbumsPanel() {
  const t = useTranslations('social');
  const { data, isLoading, isError, refetch } = useSavedAlbums();
  if (isLoading)
    return (
      <div className={grid}>
        {Array.from({ length: 6 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
    );
  if (isError) return <ErrorState onRetry={() => void refetch()} />;
  if (!data?.length)
    return <EmptyState icon={Disc3} title={t('emptyAlbums')} description={t('emptyAlbumsHint')} />;
  return (
    <div className={grid} role="list">
      {data.map((a) => (
        <AlbumCard key={a.id} album={a} showYear={false} />
      ))}
    </div>
  );
}

export function FollowedUsersPanel() {
  const t = useTranslations('social');
  const authed = useIsAuthed();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: sk.followedUsers,
    queryFn: api.social.followedUsers,
    enabled: authed,
  });
  if (isLoading)
    return (
      <div className={grid}>
        {Array.from({ length: 6 }, (_, i) => (
          <CardSkeleton key={i} round />
        ))}
      </div>
    );
  if (isError) return <ErrorState onRetry={() => void refetch()} />;
  if (!data?.length)
    return <EmptyState icon={Users} title={t('emptyPeople')} description={t('emptyPeopleHint')} />;
  return (
    <ul className={grid}>
      {data.map((u) => (
        <li key={u.id}>
          <Link
            href={`/user/${u.id}`}
            className="group block rounded-xl p-2 transition-colors hover:bg-white/[0.06] sm:p-3"
          >
            <CoverImage src={u.avatarUrl} alt="" rounded="full" kind="artist" className="w-full" />
            <span className="mt-3 block truncate text-[15px] font-semibold">{u.displayName}</span>
            <span className="block text-sm text-fg-2">{t('profileLabel')}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// ---------- Qisqa havola (`/s/<code>`) ----------

export function ShortLinkView({ code }: { code: string }) {
  const t = useTranslations('social');
  const router = useRouter();
  const { data, isError } = useQuery({
    queryKey: ['social', 'short', code],
    queryFn: () => api.social.resolveShortLink(code),
    retry: false,
  });
  useEffect(() => {
    // Faqat ichki yo'l (`/track/<id>` …) — tashqi manzilga yo'naltirilmaydi.
    if (data && /^\/(track|album|artist|playlist)\/[A-Za-z0-9-]{1,64}$/.test(data.path))
      router.replace(data.path);
  }, [data, router]);
  if (isError)
    return (
      <EmptyState
        icon={Link2Off}
        title={t('shortLinkInvalid')}
        action={{ label: t('goHome'), href: '/' }}
        className="py-24"
      />
    );
  return (
    <div className={cn('flex flex-col items-center gap-4 py-24 text-fg-2')} aria-busy>
      <Skel className="size-16 rounded-full" />
      <p>{t('shortLinkOpening')}</p>
    </div>
  );
}
