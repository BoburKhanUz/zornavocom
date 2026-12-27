import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { IconButton } from '@/components/ui/IconButton';
import { haptics } from '@/lib/haptics';
import { usePlayer } from '@/player';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';
import { useOqimAccess } from './access';
import { isOqimState } from './core';
import { oqimT, useOqimT } from './i18n';
import { oqim } from './runtime';

/** Ruxsat bo'lsa "yoqmadi"/"kamroq" bajariladi, aks holda Premium taklifi (toast). */
export function runOqimReject(
  kind: 'dislike' | 'less_like_this',
  canTune: boolean,
  trackId?: string,
) {
  if (!canTune) {
    toast({
      message: oqimT('lockedTune'),
      actionLabel: oqimT('getPremium'),
      onAction: () => router.push('/premium'),
    });
    return;
  }
  haptics.light();
  const job =
    kind === 'dislike' && trackId
      ? oqim.dislikeTrack(trackId).then(() => true)
      : oqim.rejectCurrent(kind);
  void job.then(
    () =>
      toast({
        message: oqimT(kind === 'dislike' ? 'dislikedToast' : 'lessToast'),
        tone: 'success',
      }),
    () => toast({ message: oqimT('startError'), tone: 'error' }),
  );
}

/** To'liq pleyer: oqim treki ijroda — "Yoqmadi" va "Bu oqimda kamroq". */
export function OqimActions({ color = colors.text }: { color?: string }) {
  const t = useOqimT();
  const active = usePlayer((s) => isOqimState(s) && s.index >= 0);
  const { canTune } = useOqimAccess();
  if (!active) return null;
  return (
    <View
      style={styles.row}
      accessibilityRole="toolbar"
      accessibilityLabel={t('actionsLabel')}
      testID="oqim-actions"
    >
      <IconButton
        icon="thumbs-down-outline"
        label={t('dislike')}
        color={color}
        onPress={() => runOqimReject('dislike', canTune)}
        testID="oqim-dislike"
      />
      <IconButton
        icon="remove-circle-outline"
        label={t('less')}
        color={color}
        onPress={() => runOqimReject('less_like_this', canTune)}
        testID="oqim-less"
      />
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center' } });
