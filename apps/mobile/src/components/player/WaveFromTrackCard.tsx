import type { TrackSummary } from '@zornavo/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { withAlpha, getCoverColor } from '@/lib/coverColor';
import { useOqim } from '@/oqim/core';
import { useOqimT } from '@/oqim/i18n';
import { WaveUpsellHint } from '@/oqim/WaveButton';
import { startWaveWithToast, useCurrentWave, useWaveAccess } from '@/oqim/waveRuntime';
import { colors, radius } from '@/theme';
import { waveCardState } from './extrasState';

/**
 * Pleyer kartasi "Shu trekdan to'lqin" — yagona "To'lqin" funksiyasining kirish nuqtasi (`startWave`). Joriy trek
 * to'xtamaydi — undan keyingi navbat to'lqin bilan almashtiriladi. Oqim huquqi bo'lmasa — bepul dvigatel (radio)
 * o'sha nom bilan va "Premium bilan to'lqin sizni o'rganadi" taklifi.
 */
export function WaveFromTrackCard({
  track,
  onRequireLogin,
  onRequirePremium,
}: {
  track: TrackSummary;
  onRequireLogin: () => void;
  onRequirePremium: () => void;
}) {
  const t = useOqimT();
  const access = useWaveAccess();
  const starting = useOqim((s) => s.starting);
  const wave = useCurrentWave();
  const state = waveCardState({
    flagOn: access.enabled,
    starting,
    activeForTrack: wave?.seed.type === 'track' && wave.seed.id === track.id,
  });
  if (state === 'hidden') return null;
  const free = access.authed && !access.loading && !access.canPlay;

  const tint = getCoverColor(track.coverUrl);
  const start = () => {
    if (state !== 'idle' || access.loading) return;
    void startWaveWithToast({ type: 'track', track }, access, {
      login: onRequireLogin,
      premium: onRequirePremium,
    });
  };

  const active = state === 'active';
  return (
    <View>
      <PressableScale
        onPress={start}
        disabled={active}
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityLabel={
          active ? t('fromTrackActive') : `${t('fromTrack')}. ${t('fromTrackHint')}`
        }
        accessibilityState={{ busy: state === 'starting', disabled: active }}
        style={styles.card}
        testID="player-wave-card"
      >
        <LinearGradient
          colors={[withAlpha(tint, 0.42), 'rgba(250,204,21,0.10)', 'rgba(255,255,255,0.04)']}
          locations={[0, 0.6, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {/* "Kayfiyat osmoni": yuqori o'ng burchakdan oltin nur */}
        <LinearGradient
          colors={['rgba(250,204,21,0.26)', 'rgba(250,204,21,0)']}
          start={{ x: 1, y: 0 }}
          end={{ x: 0.45, y: 0.9 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.row}>
          <View style={[styles.badge, active ? styles.badgeActive : null]}>
            <Icon name="pulse" size={20} color={active ? colors.accent : colors.onAccent} />
          </View>
          <View style={styles.text}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {active ? t('fromTrackActive') : t('fromTrack')}
            </Text>
            <Text variant="caption" color="rgba(255,255,255,0.74)" numberOfLines={2}>
              {active ? t('seedSource', { title: track.title }) : t('fromTrackHint')}
            </Text>
          </View>
          {state === 'starting' ? (
            <ActivityIndicator color={colors.accent} />
          ) : active ? null : (
            <View style={styles.play}>
              <Icon name="play" size={16} color={colors.onAccent} style={styles.playIcon} />
            </View>
          )}
        </View>
      </PressableScale>
      {wave?.engine === 'radio' || free ? (
        <WaveUpsellHint force={free} onPress={onRequirePremium} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 12,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(250,204,21,0.35)',
    padding: 16,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeActive: {
    backgroundColor: 'rgba(250,204,21,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(250,204,21,0.5)',
  },
  text: { flex: 1, gap: 2 },
  play: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playIcon: { marginLeft: 2 },
});
