import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { GenreTile } from '@/components/GenreTile';
import { useFlag } from './clientConfig';

/** Qidiruv → "Ko'rib chiqish": chartlar va kayfiyatlar (bayroqlar bilan). */
export function BrowseShortcuts({ width }: { width: number }) {
  const { t } = useTranslation('listener');
  const charts = useFlag('listener.charts');
  const moods = useFlag('listener.moods');
  if (!charts && !moods) return null;
  return (
    <View style={styles.row}>
      {charts ? (
        <GenreTile
          name={t('browse.charts')}
          hint={t('browse.chartsHint')}
          colors={['#facc15', '#b45309']}
          icon="stats-chart"
          width={width}
          onPress={() => router.push('/charts')}
        />
      ) : null}
      {moods ? (
        <GenreTile
          name={t('browse.moods')}
          hint={t('browse.moodsHint')}
          colors={['#8b5cf6', '#be185d']}
          icon="happy-outline"
          width={width}
          onPress={() => router.push('/moods')}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 8,
    maxWidth: 1000,
    alignSelf: 'center',
    width: '100%',
  },
});
