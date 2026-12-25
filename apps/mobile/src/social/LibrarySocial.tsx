import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AlbumCard, HorizontalList } from '@/components/Cards';
import { Cover } from '@/components/ui/Cover';
import { PressableScale } from '@/components/ui/PressableScale';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { PlaylistTile } from './components';
import { useFollowedPlaylists, useFollowedUsers, useSavedAlbums } from './hooks';
import { useSocialT } from './i18n';

/** Kutubxona: saqlangan albomlar, obuna bo'lingan pleylistlar va foydalanuvchilar (serverdan). */
export function LibrarySocial() {
  const { t } = useSocialT();
  const albums = useSavedAlbums();
  const playlists = useFollowedPlaylists();
  const people = useFollowedUsers();
  return (
    <>
      <SectionHeader title={t('albums')} />
      {albums.data && albums.data.length > 0 ? (
        <HorizontalList
          data={albums.data}
          keyOf={(a) => a.id}
          renderItem={(a) => <AlbumCard album={a} size={128} />}
        />
      ) : (
        <Text variant="caption" style={styles.hint}>
          {albums.isPending ? '' : `${t('emptyAlbums')}. ${t('emptyAlbumsHint')}`}
        </Text>
      )}
      {playlists.data && playlists.data.length > 0 ? (
        <>
          <SectionHeader title={t('playlistsFollowed')} />
          <HorizontalList
            data={playlists.data}
            keyOf={(p) => p.id}
            renderItem={(p) => <PlaylistTile p={p} size={128} />}
          />
        </>
      ) : null}
      <SectionHeader title={t('people')} />
      {people.data && people.data.length > 0 ? (
        <HorizontalList
          data={people.data}
          keyOf={(u) => u.id}
          renderItem={(u) => (
            <PressableScale
              style={styles.person}
              onPress={() => router.push(`/user/${u.id}`)}
              accessibilityRole="link"
              accessibilityLabel={u.displayName}
            >
              <Cover uri={u.avatarUrl} size={88} round />
              <View style={styles.personName}>
                <Text variant="label" numberOfLines={1}>
                  {u.displayName}
                </Text>
              </View>
            </PressableScale>
          )}
        />
      ) : (
        <Text variant="caption" style={styles.hint}>
          {people.isPending ? '' : `${t('emptyPeople')}. ${t('emptyPeopleHint')}`}
        </Text>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  hint: { paddingHorizontal: 16 },
  person: { width: 88, alignItems: 'center' },
  personName: { marginTop: 8, alignItems: 'center' },
});
