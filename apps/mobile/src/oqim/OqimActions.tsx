import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { IconButton } from '@/components/ui/IconButton';
import { useFlag } from '@/features/listener/clientConfig';
import { haptics } from '@/lib/haptics';
import { usePlayer } from '@/player';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { HIT } from '@/theme';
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

/**
 * To'liq pleyer: "Yoqmadi" (yurakning qarama-qarshi tomonida). To'lqinda — trek almashadi, oddiy navbatda — trek boshqa
 * tavsiya qilinmaydi. "Bu oqimda kamroq" — trek menyusida ("⋯").
 */
export function DislikeButton({ trackId }: { trackId: string }) {
  const t = useOqimT();
  const on = useFlag('listener.oqim');
  const authed = useAuth((s) => s.status === 'authed');
  const inWave = usePlayer((s) => isOqimState(s) && s.index >= 0);
  const { canTune } = useOqimAccess();
  // Joy saqlanadi: ijro tugmasi doim o'rtada turadi.
  if (!on || !authed) return <View style={styles.empty} />;
  return (
    <IconButton
      icon="thumbs-down-outline"
      label={t('dislike')}
      color="rgba(255,255,255,0.74)"
      onPress={() => runOqimReject('dislike', canTune, inWave ? undefined : trackId)}
      testID="oqim-dislike"
    />
  );
}

const styles = StyleSheet.create({ empty: { width: HIT, height: HIT } });
