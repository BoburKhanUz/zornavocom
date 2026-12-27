import { trialDaysLeft } from '@zornavo/shared';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { openPremiumUpsell, useFreeTier } from '@/stores/freeTier';
import { colors, radius } from '@/theme';

/** "Premium sinov: X kun qoldi" — faol xush kelibsiz sinovda (profil, sozlamalar, Premium ekrani). */
export function TrialBanner({ style }: { style?: StyleProp<ViewStyle> }) {
  const { t } = useTranslation('listener');
  const endsAt = useFreeTier((s) => s.trialEndsAt);
  const days = trialDaysLeft(endsAt);
  if (days <= 0) return null;
  return (
    <View style={[styles.trial, style]} testID="trial-banner" accessibilityRole="summary">
      <View style={styles.row}>
        <View style={styles.crown}>
          <Icon name="diamond" size={20} color={colors.onAccent} />
        </View>
        <View style={styles.flex}>
          <Text variant="subheading" color={colors.accent}>
            {t('freeTierTrial.banner', { days })}
          </Text>
          <Text variant="caption">{t('freeTierTrial.bannerText')}</Text>
        </View>
      </View>
      <Button
        title={t('freeTierTrial.subscribe')}
        size="sm"
        onPress={() => router.push('/premium')}
      />
    </View>
  );
}

/** Bepul tarif (`shuffleOnly`): albom/pleylist/"Yoqqanlar" ekranidagi ishora — to'plam aralash ijro etiladi. */
export function ShuffleOnlyHint({ style }: { style?: StyleProp<ViewStyle> }) {
  const { t } = useTranslation('listener');
  const shuffleOnly = useFreeTier((s) => s.shuffleOnly);
  if (!shuffleOnly) return null;
  return (
    <View style={[styles.hint, style]} testID="shuffle-only-hint">
      <Icon name="shuffle" size={18} color={colors.accent} />
      <Text variant="caption" style={styles.flex}>
        {t('freeTier.shuffleHint')}
      </Text>
      <PressableScale
        onPress={() => openPremiumUpsell('shuffle')}
        style={styles.pill}
        hitSlop={7}
        accessibilityRole="button"
        accessibilityLabel={t('freeTier.shuffleHintCta')}
      >
        <Text variant="label" color={colors.onAccent}>
          {t('freeTier.shuffleHintCta')}
        </Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  trial: {
    gap: 12,
    padding: 16,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(250,204,21,0.4)',
    backgroundColor: 'rgba(250,204,21,0.1)',
  },
  crown: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(250,204,21,0.3)',
    backgroundColor: 'rgba(250,204,21,0.08)',
  },
  pill: {
    backgroundColor: colors.accent,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
});
