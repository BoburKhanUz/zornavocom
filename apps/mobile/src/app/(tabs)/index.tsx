import { LinearGradient } from 'expo-linear-gradient';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { brand } from '@zornavo/brand';
import {
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useHome } from '@/api/hooks';
import { HomeVideos } from '@/components/media/HomeVideos';
import type { Home, HomeBlock, HomeItem } from '@/api/types';
import type { TrackSummary } from '@zornavo/shared';
import { GenreTile } from '@/components/GenreTile';
import { HomeBanners } from '@/components/HomeBanners';
import { VideoShelf } from '@/components/media/VideoCard';
import { AdBanner } from '@/components/AdBanner';
import { AlbumCard, ArtistCircle, CollectionCard, HorizontalList } from '@/components/Cards';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { TrackRow } from '@/components/TrackRow';
import { Button } from '@/components/ui/Button';
import { Cover } from '@/components/ui/Cover';
import { PressableScale } from '@/components/ui/PressableScale';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { CardRowSkeleton, Skeleton, TrackRowSkeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { ZornavoMark } from '@/components/ui/ZornavoMark';
import { playTracks } from '@/features/playback';
import { LegalBanner } from '@/features/legal/LegalBanner';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { api } from '@/api';
import { darken } from '@/lib/coverColor';
import { useCoverPalette } from '@/lib/coverPalette';
import { useAuth } from '@/stores/auth';
import { useLibrary } from '@/stores/library';
import { colors, radius } from '@/theme';
import { HomeSocialSections } from '@/social/components';
import { OqimHero } from '@/oqim/OqimHero';
import { useFlag } from '@/features/listener/clientConfig';
import { PremieresShelf, presaleHref, usePresaleFor } from '@/presale/entry';

function greetingKey(h: number) {
  if (h < 5) return 'home.greetingNight' as const;
  if (h < 12) return 'home.greetingMorning' as const;
  if (h < 18) return 'home.greetingDay' as const;
  if (h < 23) return 'home.greetingEvening' as const;
  return 'home.greetingNight' as const;
}

function Logo() {
  // Belgi + ZOʻRNAVO yozuvi (web yon paneli bilan bir xil). Qidiruv va Profil pastki tab barda bor — sarlavhada takrorlanmaydi.
  return (
    <View
      style={styles.logoRow}
      accessible
      accessibilityRole="image"
      accessibilityLabel={brand.name}
    >
      <ZornavoMark size={40} />
      <Image
        source={require('../../../assets/brand/wordmark.png')}
        style={styles.wordmark}
        resizeMode="contain"
      />
    </View>
  );
}

function PremiereHero({ premiere }: { premiere: NonNullable<Home['premiere']> }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const base = useCoverPalette(premiere.album.coverUrl).color;
  // Premyera albomining faol "Erta tinglash" sotuvi bo'lsa — karta o'sha sahifaga olib boradi (aks holda albomga).
  const presale = usePresaleFor({ albumId: premiere.album.id });
  const href = presale ? presaleHref(presale.id) : `/album/${premiere.album.id}`;
  const play = async () => {
    setBusy(true);
    try {
      const album = await api.catalog.album(premiere.album.id);
      await playTracks(album.tracks, 0, {
        source: album.title,
        playSource: 'album',
        contextId: album.id,
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.heroWrap}>
      <LinearGradient
        colors={['#141416', darken(base, 0.1), '#7c2d12']}
        locations={[0, 0.55, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.hero}
      >
        {/* RN web: "Tinglash" tugmasi havola ichida bo'lmasligi uchun havola — butun kartani qoplovchi qo'shni qatlam. */}
        <PressableScale
          scaleTo={0.985}
          onPress={() => router.push(href)}
          accessibilityRole="link"
          accessibilityLabel={`${t('home.premiere')}: ${premiere.tagline} — ${premiere.album.title}`}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.heroCover} pointerEvents="none">
          <Cover uri={premiere.album.coverUrl} size={132} radius={radius.md} />
        </View>
        <View style={styles.heroText} pointerEvents="none">
          <View style={styles.badge}>
            <Text variant="overline" color={colors.onAccent} style={styles.badgeText}>
              {t('home.premiere')}
            </Text>
          </View>
          <Text variant="display" style={styles.heroTitle} numberOfLines={1} adjustsFontSizeToFit>
            {premiere.tagline.toUpperCase()}
          </Text>
          <Text
            variant="subheading"
            color={colors.accent}
            style={styles.heroAlbum}
            numberOfLines={1}
          >
            “{premiere.album.title}”
          </Text>
          <Text variant="body" numberOfLines={2} style={styles.heroDesc}>
            {premiere.description}
          </Text>
        </View>
        <Button
          title={t('home.listenNow')}
          icon="play"
          onPress={() => void play()}
          loading={busy}
        />
      </LinearGradient>
    </View>
  );
}

/** Admin tartib sozlamagan bo'lsa — shu odatiy tartib. */
const DEFAULT_BLOCKS: HomeBlock[] = (
  [
    'hero_banner',
    'premieres',
    'trending',
    'recommendations',
    'moods',
    'new_releases',
    'videos',
    'editorial_playlists',
    'artists',
  ] as const
).map((type) => ({ type, sectionId: null, title: null }));

function legacyItems(feed: Home, type: HomeBlock['type']): HomeItem[] {
  switch (type) {
    case 'hero_banner':
      return feed.banners.map((banner) => ({ kind: 'banner', banner }));
    case 'trending':
      return feed.trending.map((track) => ({ kind: 'track', track }));
    case 'new_releases':
      return feed.newReleases.map((album) => ({ kind: 'album', album }));
    case 'editorial_playlists':
      return feed.collections.map((playlist) => ({ kind: 'playlist', playlist }));
    case 'artists':
      return feed.popularArtists.map((artist) => ({ kind: 'artist', artist }));
    default:
      return [];
  }
}

function TrackBlock({ title, tracks: all }: { title: string; tracks: TrackSummary[] }) {
  const { t } = useTranslation();
  const tracks = useVisibleTracks(all);
  if (!tracks.length) return null;
  const play = (i: number) => void playTracks(tracks, i, { source: title, playSource: 'chart' });
  return (
    <>
      <SectionHeader title={title} actionLabel={t('common.seeAll')} onAction={() => play(0)} />
      <View style={styles.listCard}>
        {tracks.slice(0, 5).map((tr, i) => (
          <TrackRow key={tr.id} track={tr} number={i + 1} onPress={() => play(i)} />
        ))}
      </View>
    </>
  );
}

/** Bosh sahifaning bitta bo'limi: admin bo'limi bo'lsa o'z elementlari, bo'lmasa odatiy ro'yxat. */
function Block({
  feed,
  block,
  cardSize,
  width,
}: {
  feed: Home;
  block: HomeBlock;
  cardSize: number;
  width: number;
}) {
  const { t } = useTranslation();
  const chartsOn = useFlag('listener.charts');
  const { type, sectionId } = block;
  if (type === 'premieres') return feed.premiere ? <PremiereHero premiere={feed.premiere} /> : null;
  if (type === 'recommendations' || type === 'moods')
    return <HomeSocialSections cardSize={cardSize} width={width} part={type} />;

  const items = sectionId
    ? (feed.sections.find((s) => s.id === sectionId)?.items ?? [])
    : legacyItems(feed, type);
  const of = <K extends HomeItem['kind']>(kind: K) =>
    items.filter((i): i is Extract<HomeItem, { kind: K }> => i.kind === kind);
  if (type === 'videos' && !items.length) return <HomeVideos />;
  if (type === 'charts')
    return chartsOn ? (
      <>
        {of('chart').map(({ chart }) => (
          <TrackBlock key={chart.title} title={chart.title} tracks={chart.top} />
        ))}
      </>
    ) : null;

  const standard = {
    hero_banner: t('home.banners'),
    trending: t('home.trending'),
    new_releases: t('home.newReleases'),
    editorial_playlists: t('home.collections'),
    artists: t('home.popularArtists'),
    genres: t('search.browse'),
    videos: t('media.homeVideos'),
    custom: t('home.banners'),
  }[type];
  const title = block.title ?? standard;
  const cards = items.filter(
    (i) => i.kind === 'album' || i.kind === 'playlist' || i.kind === 'artist',
  );
  const genres = of('genre').map((i) => i.genre);
  const videos = of('video').map((i) => i.video);
  return (
    <>
      <HomeBanners banners={of('banner').map((i) => i.banner)} />
      <TrackBlock title={title} tracks={of('track').map((i) => i.track)} />
      {cards.length > 0 ? (
        <>
          <SectionHeader title={title} />
          <HorizontalList
            data={cards}
            keyOf={(i) =>
              i.kind === 'album' ? i.album.id : i.kind === 'artist' ? i.artist.id : i.playlist.id
            }
            renderItem={(i) =>
              i.kind === 'album' ? (
                <AlbumCard album={i.album} size={cardSize} />
              ) : i.kind === 'artist' ? (
                <ArtistCircle artist={i.artist} size={cardSize * 0.76} />
              ) : (
                <CollectionCard c={i.playlist} size={cardSize} />
              )
            }
          />
        </>
      ) : null}
      {videos.length > 0 ? <VideoShelf title={title} videos={videos} /> : null}
      {genres.length > 0 ? (
        <>
          <SectionHeader title={title} />
          <HorizontalList
            data={genres}
            keyOf={(g) => g.id}
            renderItem={(g) => (
              <GenreTile
                name={g.name}
                colors={g.colors}
                width={cardSize}
                onPress={() => router.push(`/genre/${encodeURIComponent(g.id)}`)}
              />
            )}
          />
        </>
      ) : null}
    </>
  );
}

function HomeSkeleton() {
  return (
    <View>
      <View style={styles.pad}>
        <Skeleton width={200} height={32} />
      </View>
      <View style={[styles.pad, { marginTop: 20 }]}>
        <Skeleton width="100%" height={280} style={{ borderRadius: radius.xl }} />
      </View>
      <View style={[styles.pad, { marginTop: 28, marginBottom: 12 }]}>
        <Skeleton width={180} height={22} />
      </View>
      {[0, 1, 2, 3].map((i) => (
        <TrackRowSkeleton key={i} />
      ))}
      <View style={[styles.pad, { marginTop: 28, marginBottom: 12 }]}>
        <Skeleton width={150} height={22} />
      </View>
      <CardRowSkeleton />
    </View>
  );
}

export default function HomeScreen() {
  const { t } = useTranslation();
  const oqimOn = useFlag('listener.oqim');
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  const { width } = useWindowDimensions();
  const home = useHome();
  const user = useAuth((s) => s.user);
  const history = useVisibleTracks(useLibrary((s) => s.history)).slice(0, 10);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await home.refetch();
    setRefreshing(false);
  }, [home]);
  const cardSize = width >= 768 ? 180 : width < 380 ? 132 : 148;
  const isTablet = width >= 768;
  const greet = t(greetingKey(new Date().getHours()));
  const firstName = user?.displayName?.split(' ')[0];

  const blocks = home.data?.blocks ?? DEFAULT_BLOCKS;
  // "Erta tinglash" va yaqinda tinglanganlar banner/premyeradan keyin turadi.
  const head = blocks.findIndex((b) => b.type !== 'hero_banner' && b.type !== 'premieres');
  const split = head < 0 ? blocks.length : head;
  const draw = (b: HomeBlock) =>
    home.data ? (
      <Block
        key={b.sectionId ?? b.type}
        feed={home.data}
        block={b}
        cardSize={cardSize}
        width={width}
      />
    ) : null;

  // To'lqin yoqilgan bo'lsa, logo va salomlashuv uning foni ustida turadi (fon holat paneli ostidan boshlanadi).
  const header = (
    <View style={{ paddingTop: insets.top + 8 }}>
      <View style={styles.topBar}>
        <Logo />
        <View style={styles.flex} />
        <NotificationBell />
      </View>
      <Text
        variant={oqimOn ? 'heading' : 'display'}
        accessibilityRole="header"
        style={oqimOn ? styles.greetingSmall : styles.greeting}
        numberOfLines={2}
      >
        {firstName ? `${greet}, ${firstName}` : greet}
      </Text>
      <LegalBanner />
    </View>
  );

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={{ paddingBottom: bottom + 24 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={colors.accent}
          colors={[colors.accent]}
        />
      }
    >
      {oqimOn ? <OqimHero header={header} /> : header}
      <AdBanner />

      {home.isPending ? (
        <HomeSkeleton />
      ) : home.isError ? (
        <ErrorState error={home.error} onRetry={() => void home.refetch()} />
      ) : (
        <View style={isTablet ? styles.tablet : null}>
          {blocks.slice(0, split).map(draw)}
          <PremieresShelf cardSize={cardSize} />

          {history.length > 0 ? (
            <>
              <SectionHeader title={t('home.recentlyPlayed')} />
              <HorizontalList
                data={history}
                keyOf={(x) => x.id}
                renderItem={(tr) => (
                  <PressableScale
                    style={{ width: cardSize * 0.8 }}
                    onPress={() =>
                      void playTracks(history, history.indexOf(tr), {
                        source: t('home.recentlyPlayed'),
                        playSource: 'library',
                      })
                    }
                    accessibilityLabel={tr.title}
                  >
                    <Cover uri={tr.coverUrl} size={cardSize * 0.8} radius={8} />
                    <Text variant="label" numberOfLines={1} style={{ marginTop: 8 }}>
                      {tr.title}
                    </Text>
                  </PressableScale>
                )}
              />
            </>
          ) : null}

          {blocks.slice(split).map(draw)}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  pad: { paddingHorizontal: 16 },
  tablet: { maxWidth: 1000, width: '100%', alignSelf: 'center' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 8,
    height: 52,
  },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  wordmark: { width: 124, height: 19 },
  greetingSmall: { paddingHorizontal: 16, marginTop: 8, marginBottom: 12 },
  greeting: { paddingHorizontal: 16, marginTop: 12, marginBottom: 20 },
  heroWrap: { marginHorizontal: 16 },
  hero: {
    borderRadius: radius.xl,
    padding: 22,
    paddingTop: 24,
    gap: 8,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    minHeight: 270,
  },
  heroCover: {
    position: 'absolute',
    right: -18,
    top: 22,
    transform: [{ rotate: '8deg' }],
    opacity: 0.9,
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.accent,
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  badgeText: { color: colors.onAccent, letterSpacing: 0.8 },
  heroTitle: { fontSize: 40, lineHeight: 46, marginTop: 6, maxWidth: '72%' },
  heroAlbum: { fontStyle: 'italic', maxWidth: '72%' },
  heroDesc: { marginBottom: 10, color: '#cbd5e1' },
  heroText: { gap: 8 },
  listCard: { marginHorizontal: 0 },
});
