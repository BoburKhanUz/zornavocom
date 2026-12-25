import { router } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useGenres } from '@/api/hooks';
import { GenreTile } from '@/components/GenreTile';
import { StackScreen } from '@/components/StackScreen';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/StateViews';

/** Barcha janrlar (`GET /genres`) → janr sahifasi. */
export default function GenresScreen() {
  const { t } = useTranslation('listener');
  const { width } = useWindowDimensions();
  const q = useGenres();
  const columns = width >= 900 ? 4 : width >= 600 ? 3 : 2;
  const tileW = (Math.min(width, 1000) - 32 - (columns - 1) * 12) / columns;
  return (
    <StackScreen
      title={t('genre.title')}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
    >
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data && q.data.length === 0 ? (
        <EmptyState icon="musical-notes-outline" title={t('genre.empty')} />
      ) : (
        <View style={styles.grid}>
          {(q.data ?? []).map((g) => (
            <GenreTile
              key={g.id}
              name={g.name}
              colors={g.colors}
              width={tileW}
              onPress={() => router.push(`/genre/${encodeURIComponent(g.id)}`)}
            />
          ))}
          {q.isPending
            ? [0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} width={tileW} height={92} />)
            : null}
        </View>
      )}
    </StackScreen>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingHorizontal: 16,
    maxWidth: 1000,
    alignSelf: 'center',
    width: '100%',
  },
});
