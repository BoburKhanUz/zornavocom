import type { VideoSummary } from '@zornavo/shared';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { colors } from '@/theme';
import type { PlaybackState } from './usePlayback';
import { VideoThumb } from './VideoCard';

/** Muqova + ijro tugmasi; xato bo'lsa — xabar va qayta urinish. */
export function VideoPoster({
  video,
  state,
  authed,
  onStart,
}: {
  video: VideoSummary;
  state: PlaybackState;
  authed: boolean;
  onStart: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={onStart}
      disabled={state.kind === 'loading'}
      accessibilityRole="button"
      accessibilityLabel={t('media.play', { title: video.title })}
      style={StyleSheet.absoluteFill}
      testID="video-play"
    >
      <VideoThumb uri={video.thumbnailUrl} width="100%" style={styles.thumb} />
      <View style={styles.center}>
        {state.kind === 'error' ? (
          <View style={styles.errorBox} accessibilityRole="alert">
            <Icon name="alert-circle-outline" size={28} color={colors.error} />
            <Text variant="caption" style={styles.errorText}>
              {state.code === 'notReady' ? t('media.notReady') : t('media.error')}
            </Text>
            <Text variant="label" style={styles.retry}>
              {t('media.retry')}
            </Text>
          </View>
        ) : (
          <View style={styles.play}>
            {state.kind === 'loading' ? (
              <ActivityIndicator color={colors.onAccent} />
            ) : (
              <Icon name="play" size={34} color={colors.onAccent} />
            )}
          </View>
        )}
      </View>
      {!authed ? (
        <Text variant="label" style={styles.login}>
          {t('media.loginToWatch')}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  thumb: { borderRadius: 0, height: '100%' },
  center: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  play: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 4,
  },
  errorBox: {
    alignItems: 'center',
    gap: 6,
    padding: 16,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.8)',
    maxWidth: 300,
  },
  errorText: { color: '#fff', textAlign: 'center' },
  retry: { color: colors.accent },
  login: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 12,
    textAlign: 'center',
    color: '#fff',
  },
});
