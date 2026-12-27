import { buildPlanComparison, FREE_FOR_ALL_FEATURES, type PlanCell } from '@zornavo/shared';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { usePublicSettings } from '@/features/listener/clientConfig';
import { colors, radius } from '@/theme';

/**
 * Premium ekrani — Bepul va Premium taqqoslash jadvali. Qatorlar va qiymatlar sozlamalardan (`buildPlanComparison`,
 * web `/premium` bilan bir xil): skip limiti raqami, shuffle cheklovi, sifat, offline, oqim, reklama.
 */
export function PlanComparison() {
  const { t } = useTranslation('listener');
  const settings = usePublicSettings();
  const rows = buildPlanComparison(settings);
  const cell = (c: PlanCell, premium: boolean) => {
    if (c.kind === 'yes')
      return (
        <Icon
          name="checkmark"
          size={20}
          color={premium ? colors.accent : colors.textSecondary}
          accessibilityLabel={t('freeTierCompare.cell_yes')}
        />
      );
    if (c.kind === 'no')
      return (
        <Icon
          name="remove"
          size={20}
          color={colors.textMuted}
          accessibilityLabel={t('freeTierCompare.cell_no')}
        />
      );
    const params =
      c.kind === 'perHour' ? { count: c.count } : c.kind === 'kbps' ? { kbps: c.kbps } : {};
    return (
      <Text
        variant="caption"
        color={premium ? colors.accent : colors.textSecondary}
        style={styles.center}
      >
        {t(`freeTierCompare.cell_${c.kind}`, params)}
      </Text>
    );
  };
  return (
    <View style={styles.card} testID="plan-comparison">
      <Text variant="subheading">{t('freeTierCompare.title')}</Text>
      {settings.all_free_mode ? (
        <Text variant="caption">{t('freeTierCompare.allFreeNote')}</Text>
      ) : null}
      <View style={[styles.row, styles.head]}>
        <Text variant="overline" style={styles.feature}>
          {t('freeTierCompare.feature')}
        </Text>
        <Text variant="overline" style={styles.col}>
          {t('freeTierCompare.free')}
        </Text>
        <Text variant="overline" color={colors.accent} style={styles.col}>
          {t('freeTierCompare.premium')}
        </Text>
      </View>
      {rows.map((r) => (
        <View
          key={r.row}
          style={styles.row}
          accessible
          accessibilityLabel={t(`freeTierCompare.row_${r.row}`)}
        >
          <Text variant="label" style={styles.feature}>
            {t(`freeTierCompare.row_${r.row}`)}
          </Text>
          <View style={styles.col}>{cell(r.free, false)}</View>
          <View style={styles.col}>{cell(r.premium, true)}</View>
        </View>
      ))}
      <View style={styles.freeAll}>
        <Text variant="label">{t('freeTierCompare.freeForAllTitle')}</Text>
        <Text variant="caption">
          {FREE_FOR_ALL_FEATURES.map((f) => t(`freeTierCompare.freeForAll_${f}`)).join(' · ')}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  head: { paddingVertical: 6 },
  feature: { flex: 1.6, paddingRight: 8 },
  col: { flex: 1, alignItems: 'center', textAlign: 'center' },
  center: { textAlign: 'center' },
  freeAll: {
    marginTop: 8,
    gap: 4,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
});
