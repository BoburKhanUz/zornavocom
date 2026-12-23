import { useQuery } from '@tanstack/react-query';
import { OQIM_DEFAULT_SETTINGS, type OqimSettings } from '@zornavo/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { usePlayer, playerStore } from '@/player';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';
import { useOqimAccess } from './access';
import { oqimApi } from './api';
import { isOqimState, useOqim } from './core';
import { useOqimT } from './i18n';
import { oqimSummary, relaxedText } from './labels';
import { OqimRings } from './OqimRings';
import { OqimSheet } from './OqimSheet';
import { oqim } from './runtime';

const SIZE = 116;

/** Bosh sahifa: markaziy oltin tugma — shaxsiy cheksiz oqim, sozlash va xulosa chiplari (web bilan bir xil holatlar). */
export function OqimHero() {
  const t = useOqimT();
  const access = useOqimAccess();
  const { settings, relaxed, starting, sessionId } = useOqim();
  const active = usePlayer((s) => isOqimState(s) && s.queue.length > 0);
  const playing = usePlayer((s) => s.status === 'playing') && active;
  const [sheet, setSheet] = useState(false);
  const [noMatch, setNoMatch] = useState(false);
  const locked = access.authed && !access.loading && !access.canPlay;

  const prefs = useQuery({ queryKey: ['oqim', 'preferences'], queryFn: oqimApi.preferences, enabled: access.authed && access.canPlay, staleTime: 10 * 60_000 });
  useEffect(() => {
    if (prefs.data && !useOqim.getState().sessionId) useOqim.setState({ settings: prefs.data.settings });
  }, [prefs.data]);

  const requireLogin = () => {
    router.push('/login');
  };
  const begin = async (s: OqimSettings) => {
    if (useAuth.getState().status !== 'authed') return requireLogin();
    setNoMatch(false);
    try {
      const r = await oqim.start(s);
      if (r.count === 0) setNoMatch(true);
    } catch (e) {
      if (isApiError(e) && e.code === 'PREMIUM_REQUIRED') router.push('/premium');
      else toast({ message: t('startError'), tone: 'error' });
    }
  };
  const onMain = () => {
    if (locked) return router.push('/premium');
    if (active) return void playerStore.getState().togglePlay();
    void begin(access.canTune ? settings : OQIM_DEFAULT_SETTINGS);
  };
  const chips = oqimSummary(access.canTune ? settings : OQIM_DEFAULT_SETTINGS, t);
  const label = locked ? t('locked') : active ? (playing ? t('pause') : t('resume')) : t('play');

  return (
    <View style={styles.card} testID="oqim-hero">
      <Text variant="title" accessibilityRole="header" style={styles.center}>
        {t('title')}
      </Text>
      <Text variant="caption" color={colors.textSecondary} style={styles.center}>
        {active ? t('playingNow') : t('subtitle')}
      </Text>
      <View style={styles.btnWrap}>
        <OqimRings active={playing} />
        <PressableScale
          onPress={onMain}
          disabled={starting || access.loading}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ busy: starting, selected: active ? playing : undefined }}
          style={styles.btn}
          testID="oqim-play"
        >
          {starting ? (
            <ActivityIndicator color={colors.onAccent} />
          ) : (
            <Icon name={locked ? 'lock-closed' : playing ? 'pause' : 'play'} size={locked ? 40 : 48} color={colors.onAccent} style={!locked && !playing ? styles.playNudge : undefined} />
          )}
        </PressableScale>
      </View>
      {locked ? (
        <View style={styles.lockedBox}>
          <Text variant="caption" color={colors.textSecondary} style={styles.center}>
            {t('lockedHint')}
          </Text>
          <Button title={t('locked')} icon="lock-closed" size="sm" onPress={() => router.push('/premium')} style={styles.selfCenter} testID="oqim-premium-cta" />
        </View>
      ) : (
        <>
          <View style={styles.chips} accessibilityLabel={t('settingsTitle')}>
            {(chips.length ? chips : [t('summaryDefault')]).map((c) => (
              <View key={c} style={styles.chip}>
                <Text variant="caption" color={colors.textSecondary}>
                  {c}
                </Text>
              </View>
            ))}
          </View>
          <Button
            title={t('tune')}
            icon={access.canTune ? 'options-outline' : 'lock-closed'}
            kind="secondary"
            size="sm"
            onPress={() => (access.authed ? setSheet(true) : requireLogin())}
            style={styles.selfCenter}
            testID="oqim-tune"
          />
          {noMatch ? (
            <View style={styles.noMatch} accessibilityLiveRegion="polite" testID="oqim-no-match">
              <Text variant="bodyStrong">{t('noMatch')}</Text>
              <Text variant="caption" color={colors.textSecondary}>
                {t('noMatchHint')}
              </Text>
              <Button title={t('reset')} kind="ghost" size="sm" onPress={() => void begin(OQIM_DEFAULT_SETTINGS)} style={styles.selfCenter} />
            </View>
          ) : sessionId && active && relaxed.length > 0 ? (
            <Text variant="caption" color={colors.textMuted} style={styles.center} accessibilityLiveRegion="polite" testID="oqim-relaxed">
              {relaxedText(relaxed, t)}
            </Text>
          ) : null}
        </>
      )}
      <OqimSheet
        visible={sheet}
        onClose={() => setSheet(false)}
        canTune={access.canTune}
        initial={settings}
        onApply={(s) => {
          setSheet(false);
          void begin(s);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
    paddingVertical: 24,
    paddingHorizontal: 18,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(250,204,21,0.16)',
    backgroundColor: colors.bg,
    alignItems: 'center',
    gap: 10,
    overflow: 'hidden',
  },
  center: { textAlign: 'center' },
  selfCenter: { alignSelf: 'center' },
  btnWrap: { width: SIZE, height: SIZE, marginVertical: 18 },
  btn: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.accent,
    shadowOpacity: 0.45,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 0 },
    elevation: 10,
  },
  playNudge: { marginLeft: 6 },
  lockedBox: { alignItems: 'center', gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: 'rgba(255,255,255,0.04)' },
  noMatch: { alignSelf: 'stretch', alignItems: 'center', gap: 4, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
});
