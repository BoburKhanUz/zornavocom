import type { AlbumSummary, ArtistSummary } from '@zornavo/shared';
import { router } from 'expo-router';
import { FlatList, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { Collection } from '@/api/types';
import { joinArtists } from '@/lib/format';
import { colors } from '@/theme';
import { AiBadge } from './ui/AiBadge';
import { Cover } from './ui/Cover';
import { Icon } from './ui/Icon';
import { PressableScale } from './ui/PressableScale';
import { Text } from './ui/Text';

export const CARD = 148;

export function AlbumCard({ album, size = CARD }: { album: AlbumSummary; size?: number }) {
  const { t } = useTranslation();
  const year = album.releaseDate?.slice(0, 4);
  return (
    <PressableScale
      style={{ width: size }}
      onPress={() => router.push(`/album/${album.id}`)}
      accessibilityLabel={`${album.title}, ${joinArtists(album.artists)}`}
      accessibilityRole="link"
    >
      <Cover uri={album.coverUrl} size={size} radius={8} />
      <Text variant="label" numberOfLines={1} style={styles.title}>
        {album.title}
      </Text>
      <Text variant="caption" numberOfLines={1}>
        {year ? `${t(`album.type_${album.type}`)} · ${year}` : joinArtists(album.artists)}
      </Text>
    </PressableScale>
  );
}

export function CollectionCard({ c, size = CARD }: { c: Collection; size?: number }) {
  const { t } = useTranslation();
  return (
    <PressableScale
      style={{ width: size }}
      onPress={() => router.push(`/collection/${c.id}`)}
      accessibilityLabel={`${c.title}. ${c.description ?? ''}`}
      accessibilityRole="link"
    >
      <Cover uri={c.coverUrl} size={size} radius={8} />
      <Text variant="caption" numberOfLines={2} style={styles.title}>
        {c.description ?? t('common.tracksCount', { count: c.trackCount })}
      </Text>
    </PressableScale>
  );
}

export function ArtistCircle({ artist, size = 112 }: { artist: ArtistSummary; size?: number }) {
  const { t } = useTranslation();
  return (
    <PressableScale
      style={[styles.artist, { width: size }]}
      onPress={() => router.push(`/artist/${artist.id}`)}
      accessibilityLabel={artist.ai ? `${artist.name}, ${t('common.aiArtist')}` : artist.name}
      accessibilityRole="link"
    >
      <Cover uri={artist.avatarUrl} size={size} round />
      <View style={styles.artistName}>
        <Text variant="label" numberOfLines={1} style={styles.name}>
          {artist.name}
        </Text>
        {artist.verified ? (
          <Icon
            name="checkmark-circle"
            size={14}
            color={colors.accent}
            accessibilityLabel={t('common.verified')}
          />
        ) : null}
        {artist.ai ? <AiBadge kind="artist" /> : null}
      </View>
    </PressableScale>
  );
}

export function HorizontalList<T>({
  data,
  renderItem,
  keyOf,
}: {
  data: T[];
  renderItem: (item: T) => React.ReactElement;
  keyOf: (item: T) => string;
}) {
  return (
    <FlatList
      horizontal
      data={data}
      keyExtractor={keyOf}
      renderItem={({ item }) => renderItem(item)}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.hList}
      ItemSeparatorComponent={() => <View style={{ width: 14 }} />}
    />
  );
}

const styles = StyleSheet.create({
  title: { marginTop: 8, marginBottom: 2 },
  artist: { alignItems: 'center', gap: 8 },
  artistName: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' },
  // `textAlign: 'center'` emas: Android qisqargan nomning bosh harfini kesadi; markazlashni `artist` konteyneri qiladi.
  name: { flexShrink: 1 },
  hList: { paddingHorizontal: 16 },
});
