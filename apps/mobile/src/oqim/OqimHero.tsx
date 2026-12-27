import { skyKeyOf } from '@zornavo/brand';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  OQIM_ACTIVITIES,
  OQIM_DEFAULT_SETTINGS,
  type OqimActivity,
  type OqimSettings,
} from '@zornavo/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { isApiError } from '@/api/errors';
import { Cover } from '@/components/ui/Cover';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { getCoverColor } from '@/lib/coverColor';
import { haptics } from '@/lib/haptics';
import { usePlayer, playerStore } from '@/player';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors, fonts } from '@/theme';
import { useOqimAccess } from './access';
import { oqimApi } from './api';
import { isOqimState, useOqim } from './core';
import { useOqimT } from './i18n';
import { ACTIVITY_ICONS } from './icons';
import { oqimSummary, relaxedText } from './labels';
import { runOqimReject } from './OqimActions';
import { OqimMeter } from './OqimMeter';
import { OqimSheet } from './OqimSheet';
import { OqimSky } from './OqimSky';
import { oqim } from './runtime';

const shadow = {
  textShadowColor: 'rgba(0,0,0,0.55)',
  textShadowRadius: 10,
  textShadowOffset: { width: 0, height: 1 },
} as const;

/**
 * Bosh sahifa: "Mening to'lqinim" — "Kayfiyat osmoni" (web bilan bir xil holatlar). To'liq kenglikdagi
 * jonli osmon, oltin "Tinglash" tugmasi, ijroda shisha karta, bir bosishda mashg'ulot chiplari, sozlash paneli.
 */
export function OqimHero() {
  const t = useOqimT();
  const qc = useQueryClient();
  const { height } = useWindowDimensions();
  const access = useOqimAccess();
  const { settings, relaxed, starting, sessionId } = useOqim();
  const active = usePlayer((s) => isOqimState(s) && s.queue.length > 0);
  const playing = usePlayer((s) => s.status === 'playing') && active;
  const track = usePlayer((s) => (active ? (s.queue[s.index] ?? null) : null));
  const [sheet, setSheet] = useState(false);
  const [noMatch, setNoMatch] = useState(false);
  const locked = access.authed && !access.loading && !access.canPlay;

  const prefs = useQuery({
    queryKey: ['oqim', 'preferences'],
    queryFn: oqimApi.preferences,
    enabled: access.authed && access.canPlay,
    staleTime: 10 * 60_000,
  });
  useEffect(() => {
    if (prefs.data && !useOqim.getState().sessionId)
      useOqim.setState({ settings: prefs.data.settings });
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
  /** Bir bosishda mashg'ulot: ijroda — oqim qayta boshlanadi, aks holda tanlov saqlanadi. */
  const pickActivity = (a: OqimActivity) => {
    if (!access.authed) return requireLogin();
    if (!access.canTune) {
      toast({
        message: t('lockedTune'),
        actionLabel: t('getPremium'),
        onAction: () => router.push('/premium'),
      });
      return;
    }
    const next: OqimSettings = { ...settings, activity: settings.activity === a ? null : a };
    useOqim.setState({ settings: next });
    if (active) return void begin(next);
    void oqimApi
      .savePreferences(next)
      .then((p) => qc.setQueryData(['oqim', 'preferences'], p))
      .catch(() => undefined);
  };

  const effective = access.canTune ? settings : OQIM_DEFAULT_SETTINGS;
  const skyKey = skyKeyOf(locked ? null : effective.activity);
  const chips = oqimSummary(effective, t);
  const label = locked ? t('locked') : active ? (playing ? t('pause') : t('resume')) : t('play');

  return (
    <View
      style={[styles.hero, { minHeight: Math.max(520, Math.round(height * 0.64)) }]}
      testID="oqim-hero"
    >
      <OqimSky
        skyKey={skyKey}
        cover={track ? getCoverColor(track.coverUrl) : null}
        playing={playing}
        paused={active && !playing}
      />
      <View style={styles.content}>
        {active && track ? (
          <View style={styles.card} testID="oqim-card">
            <Cover uri={track.coverUrl} size="100%" radius={18} style={styles.cardCover} />
            <View style={styles.row}>
              <View style={styles.dot} />
              <Text
                variant="overline"
                color="#fff"
                numberOfLines={1}
                accessibilityRole="header"
                style={styles.flex}
              >
                {`${t('title')} · ${t(`palette.${skyKey}`)}`}
              </Text>
            </View>
            <Text variant="title" numberOfLines={1} testID="oqim-track">
              {track.title}
            </Text>
            <Text variant="body" color="rgba(255,255,255,0.9)" numberOfLines={1}>
              {track.artists.map((a) => a.name).join(', ')}
            </Text>
            <View
              style={styles.controls}
              accessibilityRole="toolbar"
              accessibilityLabel={t('actionsLabel')}
            >
              <GlassIcon
                icon="thumbs-down-outline"
                label={t('dislike')}
                onPress={() => runOqimReject('dislike', access.canTune)}
                testID="oqim-card-dislike"
              />
              <PressableScale
                onPress={onMain}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected: playing }}
                style={styles.pp}
                testID="oqim-play"
              >
                <Icon
                  name={playing ? 'pause' : 'play'}
                  size={28}
                  color={colors.onAccent}
                  style={!playing ? styles.playNudge : undefined}
                />
              </PressableScale>
              <GlassIcon
                icon="play-skip-forward"
                label={t('next')}
                onPress={() => {
                  haptics.tap();
                  void playerStore.getState().next({ userInitiated: true });
                }}
                testID="oqim-card-next"
              />
              <GlassIcon
                icon="remove-circle-outline"
                label={t('less')}
                onPress={() => runOqimReject('less_like_this', access.canTune)}
                testID="oqim-card-less"
              />
            </View>
            <OqimMeter playing={playing} />
          </View>
        ) : (
          <View style={styles.idle}>
            <View style={styles.row}>
              <View style={styles.dot} />
              <Text variant="overline" color="#fff" style={shadow}>
                {locked ? t('locked') : t(`palette.${skyKey}`)}
              </Text>
            </View>
            <Text
              accessibilityRole="header"
              style={[styles.title, shadow]}
              maxFontSizeMultiplier={1.2}
            >
              {t('title')}
            </Text>
            <Text variant="body" color="rgba(255,255,255,0.92)" style={[styles.center, shadow]}>
              {locked ? t('lockedHint') : t('subtitle')}
            </Text>
            <PressableScale
              onPress={onMain}
              disabled={starting || access.loading}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ busy: starting }}
              style={styles.pill}
              testID="oqim-play"
            >
              <View style={styles.pillIcon}>
                {starting ? (
                  <ActivityIndicator color={colors.accent} />
                ) : (
                  <Icon
                    name={locked ? 'lock-closed' : 'play'}
                    size={24}
                    color={colors.accent}
                    style={!locked ? styles.playNudge : undefined}
                  />
                )}
              </View>
              <Text style={styles.pillText}>{locked ? t('locked') : t('apply')}</Text>
            </PressableScale>
            {locked ? (
              <PressableScale
                onPress={() => router.push('/premium')}
                accessibilityRole="link"
                testID="oqim-premium-cta"
              >
                <Text variant="label" color={colors.accent}>
                  {t('getPremium')}
                </Text>
              </PressableScale>
            ) : (
              <Text
                variant="caption"
                color="rgba(255,255,255,0.88)"
                style={[styles.center, shadow]}
                accessibilityLabel={`${t('settingsTitle')}: ${(chips.length ? chips : [t('summaryDefault')]).join(', ')}`}
              >
                {(chips.length ? chips : [t('summaryDefault')]).join('  ·  ')}
              </Text>
            )}
          </View>
        )}

        {!locked ? (
          <View style={styles.bottom}>
            {noMatch ? (
              <View style={styles.status} accessibilityLiveRegion="polite" testID="oqim-no-match">
                <Text variant="bodyStrong">{t('noMatch')}</Text>
                <Text variant="caption" color="rgba(255,255,255,0.85)">
                  {t('noMatchHint')}
                </Text>
                <PressableScale
                  onPress={() => void begin(OQIM_DEFAULT_SETTINGS)}
                  accessibilityRole="button"
                >
                  <Text variant="label" color={colors.accent}>
                    {t('reset')}
                  </Text>
                </PressableScale>
              </View>
            ) : sessionId && active && relaxed.length > 0 ? (
              <Text
                variant="caption"
                color="rgba(255,255,255,0.9)"
                style={[styles.center, styles.relaxed]}
                accessibilityLiveRegion="polite"
                testID="oqim-relaxed"
              >
                {relaxedText(relaxed, t)}
              </Text>
            ) : null}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}
              accessibilityLabel={t('quickActivity')}
              testID="oqim-chips"
            >
              {OQIM_ACTIVITIES.map((a) => {
                const on = effective.activity === a;
                return (
                  <PressableScale
                    key={a}
                    onPress={() => {
                      haptics.tap();
                      pickActivity(a);
                    }}
                    disabled={starting}
                    accessibilityRole="button"
                    accessibilityLabel={t(`activity.${a}`)}
                    accessibilityState={{ selected: on }}
                    style={[styles.chip, on && styles.chipOn]}
                    hitSlop={CHIP_HIT_SLOP}
                    testID={`oqim-chip-${a}`}
                  >
                    <Icon
                      name={ACTIVITY_ICONS[a]}
                      size={16}
                      color={on ? colors.onAccent : '#fff'}
                    />
                    <Text variant="label" color={on ? colors.onAccent : '#fff'}>
                      {t(`activity.${a}`)}
                    </Text>
                  </PressableScale>
                );
              })}
              <PressableScale
                onPress={() => (access.authed ? setSheet(true) : requireLogin())}
                accessibilityRole="button"
                accessibilityLabel={t('tune')}
                style={styles.chip}
                hitSlop={CHIP_HIT_SLOP}
                testID="oqim-tune"
              >
                <Icon
                  name={access.canTune ? 'options-outline' : 'lock-closed'}
                  size={16}
                  color={colors.accent}
                />
                <Text variant="label" color="#fff">
                  {t('tune')}
                </Text>
              </PressableScale>
            </ScrollView>
          </View>
        ) : null}
      </View>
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

function GlassIcon({
  icon,
  label,
  onPress,
  testID,
}: {
  icon: 'thumbs-down-outline' | 'play-skip-forward' | 'remove-circle-outline';
  label: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.glassIcon}
      testID={testID}
    >
      <Icon name={icon} size={20} color="#fff" />
    </PressableScale>
  );
}

const glass = {
  backgroundColor: 'rgba(255,255,255,0.1)',
  borderWidth: 1,
  borderColor: 'rgba(255,255,255,0.18)',
} as const;

/** 42 dp chip + 2×2 dp = 46 dp bosish maydoni (HIG 44pt / Material 48dp ga yaqin), ko'rinish o'zgarmaydi. */
const CHIP_HIT_SLOP = { top: 2, bottom: 2 };

const styles = StyleSheet.create({
  hero: { marginTop: 8, marginBottom: 8, overflow: 'hidden', backgroundColor: colors.bg },
  content: { flex: 1, paddingTop: 28, paddingBottom: 20 },
  idle: { alignItems: 'center', paddingHorizontal: 22, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accent,
    boxShadow: `0 0 10px ${colors.accent}`,
  },
  title: {
    fontFamily: fonts.black,
    fontSize: 48,
    lineHeight: 50,
    letterSpacing: -2,
    color: '#fff',
    textAlign: 'center',
    marginTop: 4,
  },
  center: { textAlign: 'center' },
  pill: {
    marginTop: 16,
    marginBottom: 6,
    height: 72,
    borderRadius: 36,
    paddingLeft: 8,
    paddingRight: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.accent,
    boxShadow:
      '0 0 0 8px rgba(250,204,21,0.16), 0 18px 40px rgba(0,0,0,0.4), 0 0 50px rgba(250,204,21,0.35)',
  },
  pillIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillText: { fontFamily: fonts.black, fontSize: 20, color: colors.onAccent, letterSpacing: -0.3 },
  playNudge: { marginLeft: 3 },
  card: {
    marginHorizontal: 16,
    padding: 16,
    gap: 6,
    borderRadius: 26,
    ...glass,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  cardCover: { aspectRatio: 16 / 10, marginBottom: 10 },
  controls: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pp: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 0 30px rgba(250,204,21,0.45)',
  },
  glassIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    ...glass,
  },
  bottom: { marginTop: 'auto', paddingTop: 20, gap: 10 },
  status: {
    marginHorizontal: 16,
    alignItems: 'center',
    gap: 4,
    padding: 14,
    borderRadius: 16,
    ...glass,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  relaxed: { marginHorizontal: 16 },
  chips: { paddingHorizontal: 16, gap: 8 },
  chip: {
    height: 42,
    paddingHorizontal: 14,
    borderRadius: 21,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    ...glass,
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  chipOn: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
    boxShadow: '0 6px 20px rgba(250,204,21,0.35)',
  },
});
