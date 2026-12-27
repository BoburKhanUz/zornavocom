import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { usePlayerUi } from '@/stores/playerUi';
import { colors } from '@/theme';
import { useOqimT } from './i18n';
import { waveLabelKey, type WaveTarget } from './wave';
import { startWaveWithToast, useCurrentWave, useWaveAccess } from './waveRuntime';
import { openPremiumUpsell } from '@/stores/freeTier';

const go = (href: '/login' | '/premium') => {
  usePlayerUi.getState().setExpanded(false);
  router.push(href);
};
export const waveNav = { login: () => go('/login'), premium: () => openPremiumUpsell('oqim') };

/** Sahifa tugmasi (trek / artist / albom): "Shu trekdan / Artistdan / Albomdan to'lqin" — yagona `startWave`. */
export function WaveButton({
  target,
  color = colors.textSecondary,
}: {
  target: WaveTarget;
  color?: string;
}) {
  const t = useOqimT();
  const access = useWaveAccess();
  const [busy, setBusy] = useState(false);
  return (
    <IconButton
      icon="pulse"
      label={t(waveLabelKey(target.type))}
      color={color}
      disabled={busy || access.loading}
      testID={`wave-button-${target.type}`}
      onPress={async () => {
        setBusy(true);
        await startWaveWithToast(target, access, waveNav);
        setBusy(false);
      }}
    />
  );
}

/**
 * Yorliqli variant (albom sahifasi): amallar qatori 390pt ekranda yana bitta ikonka sig'dirmaydi — sarlavha ostida
 * "Albomdan to'lqin" tugmasi (artist sahifasidagi obuna qatori kabi).
 */
export function WaveChip({ target }: { target: WaveTarget }) {
  const t = useOqimT();
  const access = useWaveAccess();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      title={t(waveLabelKey(target.type))}
      kind="secondary"
      size="sm"
      icon="pulse"
      loading={busy}
      disabled={access.loading}
      testID={`wave-button-${target.type}`}
      onPress={async () => {
        setBusy(true);
        await startWaveWithToast(target, access, waveNav);
        setBusy(false);
      }}
    />
  );
}

/** Kichik taklif: bepul dvigatelda ijro etilayotgan to'lqin — "Premium bilan to'lqin sizni o'rganadi" (`/premium`). */
export function WaveUpsellHint({
  force = false,
  onPress,
}: {
  force?: boolean;
  onPress?: () => void;
}) {
  const t = useOqimT();
  const w = useCurrentWave();
  const access = useWaveAccess();
  if (!access.enabled || (!force && w?.engine !== 'radio')) return null;
  return (
    <PressableScale
      onPress={onPress ?? waveNav.premium}
      accessibilityRole="link"
      style={styles.hint}
      testID="wave-upsell"
    >
      <Icon name="sparkles" size={14} color={colors.accent} />
      <Text variant="caption" color={colors.accent} style={styles.hintText}>
        {t('waveUpsell')}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  hint: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(250,204,21,0.45)',
    backgroundColor: 'rgba(250,204,21,0.10)',
  },
  hintText: { fontWeight: '600' },
});
