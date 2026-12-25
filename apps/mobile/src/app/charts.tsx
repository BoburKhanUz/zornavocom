import { CHART_PERIODS, formatDate, type ClientChartPeriod } from '@zornavo/shared';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useChart } from '@/api/listenerHooks';
import { StackScreen } from '@/components/StackScreen';
import { TrackRow } from '@/components/TrackRow';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { TrackRowSkeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { useFlag } from '@/features/listener/clientConfig';
import { playTracks } from '@/features/playback';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { colors, radius } from '@/theme';

function Movement({ rank, previousRank }: { rank: number; previousRank: number | null }) {
  const { t } = useTranslation('listener');
  if (previousRank === null)
    return (
      <Text
        variant="overline"
        color={colors.accent}
        accessibilityLabel={t('charts.new')}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        style={styles.newBadge}
      >
        {t('charts.new')}
      </Text>
    );
  const d = previousRank - rank;
  if (d === 0)
    return (
      <Icon
        name="remove"
        size={14}
        color={colors.textMuted}
        accessibilityLabel={t('charts.same')}
      />
    );
  return d > 0 ? (
    <Icon
      name="caret-up"
      size={14}
      color={colors.success}
      accessibilityLabel={t('charts.up', { count: d })}
    />
  ) : (
    <Icon
      name="caret-down"
      size={14}
      color={colors.error}
      accessibilityLabel={t('charts.down', { count: -d })}
    />
  );
}

/** Chartlar: kunlik / haftalik / oylik (`GET /charts/:period`). `listener.charts` bayrog'i bilan boshqariladi. */
export default function ChartsScreen() {
  const { t, i18n } = useTranslation('listener');
  const { t: tc } = useTranslation();
  const enabled = useFlag('listener.charts');
  const [period, setPeriod] = useState<ClientChartPeriod>('weekly');
  const q = useChart(period, enabled);
  const items = q.data?.items ?? [];
  const visible = useVisibleTracks(items.map((i) => i.track));
  const rows = items.filter((i) => visible.some((v) => v.id === i.track.id));
  const play = (i: number) =>
    void playTracks(visible, i, { source: t('charts.title'), playSource: 'chart' });

  if (!enabled)
    return (
      <StackScreen title={t('charts.title')}>
        <EmptyState icon="stats-chart-outline" title={t('charts.unavailable')} />
      </StackScreen>
    );

  return (
    <StackScreen
      title={t('charts.title')}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      right={
        visible.length > 0 ? (
          <IconButton
            icon="play-circle"
            size={36}
            color={colors.accent}
            label={tc('common.play')}
            onPress={() => play(0)}
          />
        ) : undefined
      }
    >
      <View style={styles.tabs} accessibilityRole="tablist">
        {CHART_PERIODS.map((p) => (
          <PressableScale
            key={p}
            hitSlop={{ top: 4, bottom: 4 }}
            style={[styles.tab, p === period && styles.tabActive]}
            onPress={() => setPeriod(p)}
            accessibilityRole="tab"
            accessibilityState={{ selected: p === period }}
            accessibilityLabel={t(`charts.${p}`)}
          >
            <Text variant="label" color={p === period ? colors.onAccent : colors.text}>
              {t(`charts.${p}`)}
            </Text>
          </PressableScale>
        ))}
      </View>
      {q.data && rows.length > 0 ? (
        <Text variant="caption" style={styles.updated}>
          {t('charts.updated', {
            date: formatDate(q.data.updatedAt, i18n.language, {
              month: 'short',
              year: false,
              time: true,
            }),
          })}
        </Text>
      ) : null}
      {q.isPending ? (
        [0, 1, 2, 3, 4, 5].map((i) => <TrackRowSkeleton key={i} />)
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="stats-chart-outline"
          title={t('charts.empty')}
          hint={t('charts.emptyHint')}
        />
      ) : (
        rows.map((r, i) => (
          <View key={`${r.rank}-${r.track.id}`} style={styles.row}>
            <View style={styles.rank}>
              <Text variant="bodyStrong" color={r.rank <= 3 ? colors.accent : colors.text}>
                {String(r.rank)}
              </Text>
              <Movement rank={r.rank} previousRank={r.previousRank} />
            </View>
            <View style={styles.flex}>
              <TrackRow track={r.track} onPress={() => play(i)} />
            </View>
          </View>
        ))
      )}
    </StackScreen>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  tab: {
    paddingHorizontal: 16,
    minHeight: 36,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: { backgroundColor: colors.accent },
  updated: { paddingHorizontal: 16, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center' },
  rank: { width: 48, alignItems: 'center', marginLeft: 4, gap: 2 },
  newBadge: { fontSize: 10, letterSpacing: 0.2 },
  flex: { flex: 1 },
});
