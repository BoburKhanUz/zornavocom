import { router } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { GenreTile } from '@/components/GenreTile';
import { StackScreen } from '@/components/StackScreen';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/StateViews';
import { useFlag } from '@/features/listener/clientConfig';
import { useMoods } from '@/social/hooks';

/** Kayfiyatlar (`GET /moods`). `listener.moods` bayrog'i bilan boshqariladi. */
export default function MoodsScreen() {
  const { t } = useTranslation('listener');
  const enabled = useFlag('listener.moods');
  const { width } = useWindowDimensions();
  const q = useMoods(enabled);
  const columns = width >= 900 ? 4 : width >= 600 ? 3 : 2;
  const tileW = (Math.min(width, 1000) - 32 - (columns - 1) * 12) / columns;
  if (!enabled)
    return (
      <StackScreen title={t('mood.title')}>
        <EmptyState icon="happy-outline" title={t('mood.unavailable')} />
      </StackScreen>
    );
  return (
    <StackScreen
      title={t('mood.title')}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
    >
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data && q.data.length === 0 ? (
        <EmptyState icon="happy-outline" title={t('mood.empty')} />
      ) : (
        <View style={styles.grid}>
          {(q.data ?? []).map((m) => (
            <GenreTile
              key={m.id}
              name={m.name}
              colors={m.colors}
              icon="happy-outline"
              width={tileW}
              height={112}
              onPress={() => router.push(`/mood/${encodeURIComponent(m.id)}`)}
            />
          ))}
          {q.isPending
            ? [0, 1, 2, 3].map((i) => <Skeleton key={i} width={tileW} height={112} />)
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
