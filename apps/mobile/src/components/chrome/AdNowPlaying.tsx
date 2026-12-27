import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { adController, useAdState } from '@/ads';
import { Icon } from '@/components/ui/Icon';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { usePlayer } from '@/player';
import { colors, layout, radius } from '@/theme';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Audio reklama vaqtida mini pleyer o'rnida: "Reklama", qolgan vaqt, o'tkazish (ruxsat bo'lsa), "Batafsil". */
export function AdNowPlaying() {
  const { t } = useTranslation();
  const ad = useAdState((s) => s.current);
  const status = usePlayer((s) => s.status);
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  const togglePlay = usePlayer((s) => s.togglePlay);
  if (!ad) return null;
  const total = duration || (ad.durationMs ?? 0) / 1000;
  const left = Math.max(0, Math.ceil(total - position));
  const skipAt =
    ad.skippableAfterMs === null
      ? null
      : Math.max(0, Math.ceil(ad.skippableAfterMs / 1000 - position));
  const progress = total > 0 ? Math.min(1, position / total) : 0;
  return (
    <View style={styles.wrap} testID="ad-now-playing">
      <View
        style={styles.card}
        accessibilityRole="summary"
        accessibilityLabel={`${t('ads.label')}: ${ad.title ?? t('ads.sponsored')}`}
      >
        <View style={styles.icon}>
          <Icon name="megaphone" size={22} color={colors.accent} />
        </View>
        <View style={styles.meta}>
          <Text variant="label" numberOfLines={1}>
            {ad.title ?? t('ads.sponsored')}
          </Text>
          <View style={styles.subRow}>
            <View style={styles.badge}>
              <Text variant="caption" color={colors.onAccent} style={styles.badgeText}>
                {t('ads.label')}
              </Text>
            </View>
            <Text
              variant="caption"
              color={colors.accent}
              numberOfLines={1}
              accessibilityLabel={t('ads.endsIn', { seconds: left })}
            >
              {clock(left)}
            </Text>
          </View>
        </View>
        {ad.clickUrl ? (
          <PressableScale
            accessibilityRole="link"
            accessibilityLabel={t('ads.learnMore')}
            onPress={() => void adController.click(ad)}
            style={styles.action}
          >
            <Icon name="open-outline" size={20} color={colors.text} />
          </PressableScale>
        ) : null}
        {skipAt !== null ? (
          skipAt > 0 ? (
            <View
              style={styles.action}
              accessible
              accessibilityLabel={t('ads.skipIn', { seconds: skipAt })}
            >
              <View style={styles.countdown}>
                <Text variant="caption" style={styles.countdownText}>
                  {skipAt}
                </Text>
              </View>
            </View>
          ) : (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={t('ads.skip')}
              onPress={() => void adController.skip()}
              style={styles.action}
            >
              <Icon name="play-skip-forward" size={20} color={colors.text} />
            </PressableScale>
          )
        ) : null}
        <PlayPauseButton
          playing={status === 'playing'}
          loading={status === 'loading'}
          onPress={() => void togglePlay()}
          size={44}
          variant="plain"
        />
        <View
          style={styles.track}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View style={[styles.fill, { width: `${progress * 100}%` }]} />
        </View>
      </View>
      <PressableScale
        accessibilityRole="link"
        onPress={() => router.push('/premium')}
        style={styles.removeAds}
      >
        <Text variant="caption" color={colors.accent}>
          {t('ads.removeAds')}
        </Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 8, paddingBottom: 8, gap: 4 },
  card: {
    height: layout.miniPlayerHeight,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
    paddingRight: 4,
    gap: 8,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: 'rgba(250,204,21,0.3)',
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 6,
    backgroundColor: 'rgba(250,204,21,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  meta: { flex: 1, gap: 2 },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { backgroundColor: colors.accent, borderRadius: 4, paddingHorizontal: 5 },
  badgeText: { fontSize: 10, fontWeight: '700' },
  action: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  countdown: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countdownText: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  track: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 0,
    height: 2,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: 1,
  },
  fill: { height: 2, backgroundColor: colors.accent, borderRadius: 1 },
  removeAds: {
    alignSelf: 'center',
    minHeight: 24,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
  },
});
