import { OQIM_DEFAULT_SETTINGS, type TrackSummary } from '@zornavo/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { isApiError } from '@/api/errors';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { useFlag } from '@/features/listener/clientConfig';
import { withAlpha, getCoverColor } from '@/lib/coverColor';
import { useOqimAccess } from '@/oqim/access';
import { isOqimState, useOqim } from '@/oqim/core';
import { useOqimT } from '@/oqim/i18n';
import { oqim } from '@/oqim/runtime';
import { usePlayer } from '@/player';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors, radius } from '@/theme';
import { waveCardState } from './extrasState';

/**
 * "Shu trekdan to'lqin": joriy trekdan "Mening to'lqinim" oqimi (`POST /oqim/start {seedTrackId}`). Joriy trek
 * to'xtamaydi — undan keyingi navbat oqim bilan almashtiriladi. Kirish — oqimning mavjud qoidasi (`oqimCanPlay`);
 * bepul foydalanuvchi `tuning_premium` rejimida standart sozlama bilan boshlaydi.
 */
export function WaveFromTrackCard({ track, onRequireLogin, onRequirePremium }: { track: TrackSummary; onRequireLogin: () => void; onRequirePremium: () => void }) {
  const t = useOqimT();
  const flagOn = useFlag('listener.oqim');
  const access = useOqimAccess();
  const starting = useOqim((s) => s.starting);
  const seedId = useOqim((s) => s.seedTrackId);
  const inOqim = usePlayer((s) => isOqimState(s));
  const state = waveCardState({ flagOn, locked: access.authed && !access.loading && !access.canPlay, starting, activeForTrack: inOqim && seedId === track.id });
  if (state === 'hidden') return null;

  const tint = getCoverColor(track.coverUrl);
  const start = () => {
    if (state === 'locked') return onRequirePremium();
    if (state !== 'idle') return;
    if (useAuth.getState().status !== 'authed') return onRequireLogin();
    const settings = access.canTune ? useOqim.getState().settings : OQIM_DEFAULT_SETTINGS;
    oqim.startFromTrack(track, settings).then(
      () => toast({ message: t('fromTrackStarted', { title: track.title }), tone: 'success' }),
      (e: unknown) => {
        if (isApiError(e) && e.code === 'PREMIUM_REQUIRED') onRequirePremium();
        else toast({ message: t('startError'), tone: 'error' });
      },
    );
  };

  const active = state === 'active';
  return (
    <PressableScale
      onPress={start}
      disabled={active}
      scaleTo={0.985}
      accessibilityRole="button"
      accessibilityLabel={active ? t('fromTrackActive') : `${t('fromTrack')}. ${t('fromTrackHint')}`}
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
      <LinearGradient colors={['rgba(250,204,21,0.26)', 'rgba(250,204,21,0)']} start={{ x: 1, y: 0 }} end={{ x: 0.45, y: 0.9 }} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <View style={styles.row}>
        <View style={[styles.badge, active ? styles.badgeActive : null]}>
          <Icon name={state === 'locked' ? 'lock-closed' : active ? 'pulse' : 'radio-outline'} size={20} color={active ? colors.accent : colors.onAccent} />
        </View>
        <View style={styles.text}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {active ? t('fromTrackActive') : t('fromTrack')}
          </Text>
          <Text variant="caption" color="rgba(255,255,255,0.74)" numberOfLines={2}>
            {active ? t('seedSource', { title: track.title }) : state === 'locked' ? t('lockedHint') : t('fromTrackHint')}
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
  );
}

const styles = StyleSheet.create({
  card: { marginTop: 12, borderRadius: radius.lg, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(250,204,21,0.35)', padding: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badge: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  badgeActive: { backgroundColor: 'rgba(250,204,21,0.16)', borderWidth: 1, borderColor: 'rgba(250,204,21,0.5)' },
  text: { flex: 1, gap: 2 },
  play: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  playIcon: { marginLeft: 2 },
});
