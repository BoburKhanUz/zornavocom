import { formatCountdown, PREMIUM_UPSELL_BENEFITS } from '@zornavo/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { usePublicSettings } from '@/features/listener/clientConfig';
import { useFreeTier } from '@/stores/freeTier';
import { useRetained } from '@/lib/useRetained';
import { colors, radius } from '@/theme';

/** Teskari sanoq (soniya) — `retryAt` gacha, har soniyada yangilanadi. */
export function useCountdown(retryAt: number | null | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!retryAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [retryAt]);
  return retryAt ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : 0;
}

/**
 * Yagona Premium upsell oynasi (PremiumGate): bepul tarif cheklovlari (aralash ijro, bittasini takrorlash, skip limiti,
 * sifat, offline, oqim, erta kirish) `openPremiumUpsell(reason)` bilan shu oynani ochadi. `_layout` da bir marta.
 */
export function PremiumUpsellSheet() {
  const { t } = useTranslation('listener');
  const open = useFreeTier((s) => s.upsell);
  // Yopilayotganda (`upsell` allaqachon null) oxirgi so'rov ko'rinib turadi: skip limiti oynasi yopilish animatsiyasida
  // umumiy "ZoʻrNavo Premium" matniga almashib "miltillamasin".
  const upsell = useRetained(open);
  const close = useFreeTier((s) => s.closeUpsell);
  const settings = usePublicSettings();
  const reason = upsell?.reason ?? 'generic';
  const left = useCountdown(reason === 'skip' ? upsell?.retryAt : null);
  const limit = upsell?.limit ?? settings.free_skip_limit_per_hour;

  return (
    <BottomSheet visible={open !== null} onClose={close}>
      <View style={styles.body} testID="premium-upsell">
        <View style={styles.crown}>
          <Icon name="diamond" size={24} color={colors.onAccent} />
        </View>
        <Text variant="heading" accessibilityRole="header">
          {t(`freeTierReasons.${reason}_title`)}
        </Text>
        <Text variant="body">{t(`freeTierReasons.${reason}_text`, { count: limit })}</Text>
        {reason === 'skip' ? (
          <View style={styles.timer} accessibilityLiveRegion="polite">
            <Icon name="timer-outline" size={18} color={colors.accent} />
            <Text variant="label" color={colors.accent}>
              {left > 0
                ? t('freeTierUpsell.skipCountdown', { time: formatCountdown(left) })
                : t('freeTierUpsell.skipReady')}
            </Text>
          </View>
        ) : null}
        <Text variant="overline" style={styles.benefitsTitle}>
          {t('freeTierUpsell.benefitsTitle')}
        </Text>
        {PREMIUM_UPSELL_BENEFITS.map((b) => (
          <View key={b} style={styles.benefit}>
            <Icon name="checkmark-circle" size={20} color={colors.accent} />
            <Text variant="bodyStrong">{t(`freeTierUpsell.benefit_${b}`)}</Text>
          </View>
        ))}
        <Button
          title={t('freeTierUpsell.cta')}
          size="lg"
          fullWidth
          style={styles.cta}
          testID="premium-upsell-cta"
          onPress={() => {
            close();
            router.push('/premium');
          }}
        />
        <Button title={t('freeTierUpsell.later')} kind="ghost" fullWidth onPress={close} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, paddingBottom: 8, gap: 8 },
  crown: {
    width: 48,
    height: 48,
    borderRadius: radius.lg,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  timer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(250,204,21,0.12)',
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 4,
  },
  benefitsTitle: { marginTop: 10 },
  benefit: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2 },
  cta: { marginTop: 14 },
});
