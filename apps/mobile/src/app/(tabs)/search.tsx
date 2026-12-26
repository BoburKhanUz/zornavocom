import { router } from 'expo-router';
import { useRef, useState } from 'react';
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useDebounced, useGenres, useSearch } from '@/api/hooks';
import { AlbumCard, ArtistCircle, HorizontalList } from '@/components/Cards';
import { VideoCard } from '@/components/media/VideoCard';
import { BrowseShortcuts } from '@/features/listener/BrowseShortcuts';
import { GenreTile } from '@/components/GenreTile';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { ScreenHeader } from '@/components/ScreenHeader';
import { TrackRow } from '@/components/TrackRow';
import { Cover } from '@/components/ui/Cover';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Skeleton, TrackRowSkeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { playTracks } from '@/features/playback';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { useRecentSearches } from '@/stores/recentSearches';
import { colors, radius, noOutline } from '@/theme';
import { GRID_MAX_WIDTH, gridTileWidth } from '@/lib/responsive';
import { suggestRecent } from '@/lib/search';

/** Qidiruv so'zlari (tarix yoki yozayotganda taklif): bosilsa maydonga qo'yiladi. */
function QueryChips({ items, onPick }: { items: readonly string[]; onPick: (q: string) => void }) {
  return (
    <View style={styles.chips}>
      {items.map((r) => (
        <PressableScale
          key={r}
          style={styles.chip}
          hitSlop={{ top: 2, bottom: 2 }}
          onPress={() => onPick(r)}
          accessibilityLabel={r}
        >
          <Icon name="time-outline" size={16} color={colors.textSecondary} />
          <Text variant="label" numberOfLines={1} style={styles.chipText}>
            {r}
          </Text>
        </PressableScale>
      ))}
    </View>
  );
}

export default function SearchScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  const { width } = useWindowDimensions();
  const [q, setQ] = useState('');
  const input = useRef<TextInputInstance>(null);
  const debounced = useDebounced(q, 250);
  const search = useSearch(debounced);
  const genres = useGenres();
  const recent = useRecentSearches();
  const tracks = useVisibleTracks(search.data?.tracks);
  const tileW = gridTileWidth(width);
  const active = q.trim().length > 0;
  const remember = () => recent.add(q);
  const past = suggestRecent(q, recent.items);

  const results = search.data;
  const empty =
    results &&
    tracks.length === 0 &&
    results.artists.length === 0 &&
    results.albums.length === 0 &&
    results.videos.length === 0;
  const topArtist = results?.artists[0];

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader title={t('search.title')} maxWidth={GRID_MAX_WIDTH} />
      <View style={styles.column}>
        <View style={styles.inputWrap}>
          <Icon name="search" size={20} color={colors.bg} />
          <TextInput
            ref={input}
            value={q}
            onChangeText={setQ}
            placeholder={t('search.placeholder')}
            placeholderTextColor="#52525b"
            style={styles.input}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            onSubmitEditing={remember}
            accessibilityLabel={t('search.placeholder')}
            maxFontSizeMultiplier={1.4}
            clearButtonMode="never"
          />
          {q ? (
            <IconButton
              icon="close-circle"
              label={t('a11y.clearSearch')}
              color="#3f3f46"
              size={20}
              onPress={() => setQ('')}
            />
          ) : null}
        </View>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.column, { paddingBottom: bottom + 24 }]}
      >
        {past.length > 0 ? (
          <View style={styles.past} accessibilityLabel={t('search.recent')} testID="search-past">
            <QueryChips items={past} onPick={setQ} />
          </View>
        ) : null}
        {!active ? (
          <>
            {recent.items.length > 0 ? (
              <>
                <SectionHeader
                  title={t('search.recent')}
                  actionLabel={t('search.clearRecent')}
                  onAction={recent.clear}
                />
                <QueryChips items={recent.items} onPick={setQ} />
              </>
            ) : null}
            <BrowseShortcuts width={tileW} />
            <SectionHeader
              title={t('search.browse')}
              actionLabel={t('common.seeAll')}
              onAction={() => router.push('/genres')}
            />
            {genres.isError ? (
              <ErrorState error={genres.error} onRetry={() => void genres.refetch()} />
            ) : null}
            <View style={styles.grid}>
              {(genres.data ?? []).map((g) => (
                <GenreTile
                  key={g.id}
                  name={g.name}
                  colors={g.colors}
                  width={tileW}
                  onPress={() => router.push(`/genre/${encodeURIComponent(g.id)}`)}
                />
              ))}
              {genres.isPending
                ? [0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} width={tileW} height={92} />)
                : null}
            </View>
          </>
        ) : search.isError ? (
          <ErrorState error={search.error} onRetry={() => void search.refetch()} />
        ) : !results || (search.isFetching && debounced !== q.trim() && !results) ? (
          [0, 1, 2, 3, 4, 5].map((i) => <TrackRowSkeleton key={i} />)
        ) : empty ? (
          <EmptyState
            icon="search-outline"
            title={t('search.noResults', { query: debounced })}
            hint={t('search.noResultsHint')}
          />
        ) : (
          <View style={search.isFetching ? styles.fetching : null}>
            {topArtist ? (
              <>
                <SectionHeader title={t('search.topResult')} />
                <PressableScale
                  style={styles.top}
                  onPress={() => {
                    remember();
                    Keyboard.dismiss();
                    router.push(`/artist/${topArtist.id}`);
                  }}
                  accessibilityRole="link"
                  accessibilityLabel={topArtist.name}
                >
                  <Cover uri={topArtist.avatarUrl} size={84} round />
                  <View style={styles.topText}>
                    <Text variant="heading" numberOfLines={1}>
                      {topArtist.name}
                    </Text>
                    <Text variant="caption">{t('search.artistLabel')}</Text>
                  </View>
                  <Icon name="chevron-forward" size={20} color={colors.textSecondary} />
                </PressableScale>
              </>
            ) : null}
            {tracks.length > 0 ? (
              <>
                <SectionHeader title={t('search.tracks')} />
                {tracks.slice(0, 8).map((tr, i) => (
                  <TrackRow
                    key={tr.id}
                    track={tr}
                    onPress={() => {
                      remember();
                      void playTracks(tracks, i, {
                        source: `“${debounced}”`,
                        playSource: 'search',
                      });
                    }}
                  />
                ))}
              </>
            ) : null}
            {results.artists.length > 1 ? (
              <>
                <SectionHeader title={t('search.artists')} />
                <HorizontalList
                  data={results.artists}
                  keyOf={(a) => a.id}
                  renderItem={(a) => <ArtistCircle artist={a} size={104} />}
                />
              </>
            ) : null}
            {results.albums.length > 0 ? (
              <>
                <SectionHeader title={t('search.albums')} />
                <HorizontalList
                  data={results.albums}
                  keyOf={(a) => a.id}
                  renderItem={(a) => <AlbumCard album={a} size={140} />}
                />
              </>
            ) : null}
            {results.videos.length > 0 ? (
              <>
                <SectionHeader title={t('search.videos')} />
                <HorizontalList
                  data={results.videos}
                  keyOf={(v) => v.id}
                  renderItem={(v) => <VideoCard video={v} width={Math.min(260, width * 0.72)} />}
                />
              </>
            ) : null}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    paddingLeft: 14,
    paddingRight: 2,
    backgroundColor: '#f4f4f5',
    borderRadius: radius.md,
    minHeight: 48,
  },
  input: {
    flex: 1,
    minWidth: 0,
    ...noOutline,
    color: colors.bg,
    fontFamily: 'Inter_500Medium',
    fontSize: 16,
    paddingVertical: 12,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 },
  past: { paddingTop: 12 },
  chipText: { flexShrink: 1 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 40,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceRaised,
    maxWidth: '100%',
  },
  // Planshetda qidiruv maydoni, sarlavhalar va panjara bitta markaziy ustunda (kataklar `gridTileWidth` bilan mos).
  column: { width: '100%', maxWidth: GRID_MAX_WIDTH, alignSelf: 'center' },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingHorizontal: 16,
    maxWidth: GRID_MAX_WIDTH,
    alignSelf: 'center',
    width: '100%',
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginHorizontal: 16,
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  topText: { flex: 1, gap: 4 },
  fetching: { opacity: 0.7 },
});
