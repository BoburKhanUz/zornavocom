import type { TrackSummary } from '@zornavo/shared';
import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import { api } from '@/api';
import { isApiError } from '@/api/errors';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { useFlag } from '@/features/listener/clientConfig';
import { apiErrorText } from '@/i18n';
import { getOfflineDownloads, useDownloads } from '@/lib/offline/downloads';
import { useAuth } from '@/stores/auth';
import { useLibrary } from '@/stores/library';
import { toast } from '@/stores/toast';
import { colors, HIT } from '@/theme';
import { downloadButtonState } from './extrasState';
import { ProgressRing } from './ProgressRing';

/** To'liq pleyer: yuklab olish (offline). Mavjud `useDownloads().toggle` amali ishlatiladi — yangi ombor mantig'i yo'q. */
export function DownloadButton({
  track,
  color,
  onRequirePremium,
  style,
}: {
  track: TrackSummary;
  color: string;
  onRequirePremium: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useTranslation();
  const authed = useAuth((s) => s.status === 'authed');
  const downloaded = useDownloads((s) => s.ids.includes(track.id));
  const busy = useDownloads((s) => s.busy.includes(track.id));
  const progress = useDownloads((s) => s.progress[track.id]);
  const flagOn = useFlag('listener.offline_downloads');
  const supported = getOfflineDownloads() !== null;
  const ent = useQuery({
    queryKey: ['entitlements'],
    queryFn: api.player.entitlements,
    enabled: authed && supported,
    staleTime: 5 * 60_000,
  });
  const state = downloadButtonState({
    supported,
    authed,
    flagOn,
    downloaded,
    busy,
    allowed: ent.data?.offline.allowed,
  });
  if (state === 'hidden') return null;

  const percent = Math.round((progress ?? 0) * 100);
  const label =
    state === 'downloaded'
      ? t('player.downloaded')
      : state === 'downloading'
        ? t('player.downloading', { percent })
        : state === 'locked'
          ? t('player.downloadPremium')
          : t('player.download');

  const onPress = () => {
    if (state === 'locked') return onRequirePremium();
    if (state === 'downloading') return;
    useLibrary.getState().pushTrackCache(track);
    useDownloads
      .getState()
      .toggle(track.id)
      .then(
        (r) =>
          toast({
            message:
              r === 'downloaded'
                ? t('downloads.done', { title: track.title })
                : t('downloads.removed'),
            tone: 'success',
          }),
        (e: unknown) => {
          if (isApiError(e) && e.code === 'PREMIUM_REQUIRED') return onRequirePremium();
          toast({
            message: (isApiError(e) ? apiErrorText(e.code) : null) ?? t('downloads.failed'),
            tone: 'error',
          });
        },
      );
  };

  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: state === 'downloading', checked: state === 'downloaded' }}
      scaleTo={0.88}
      style={[styles.btn, style]}
      testID="player-download"
    >
      {state === 'downloading' ? (
        <View style={styles.ringBox} testID="player-download-progress">
          {progress === undefined ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <ProgressRing
              size={24}
              stroke={2.5}
              progress={progress}
              color={colors.accent}
              track="rgba(255,255,255,0.22)"
            />
          )}
          <View style={styles.stop} />
        </View>
      ) : state === 'downloaded' ? (
        <View style={styles.done} testID="player-download-done">
          <Icon name="checkmark" size={15} color={colors.onAccent} />
        </View>
      ) : (
        <View>
          <Icon name="arrow-down-circle-outline" size={24} color={color} />
          {state === 'locked' ? (
            <View style={styles.lock} testID="player-download-locked">
              <Icon name="lock-closed" size={8} color={colors.onAccent} />
            </View>
          ) : null}
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: HIT,
    height: HIT,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
  },
  ringBox: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  stop: {
    position: 'absolute',
    width: 7,
    height: 7,
    borderRadius: 1.5,
    backgroundColor: colors.accent,
  },
  done: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lock: {
    position: 'absolute',
    right: -3,
    bottom: -2,
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
