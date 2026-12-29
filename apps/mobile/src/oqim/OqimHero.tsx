import { skyKeyOf } from '@zornavo/brand';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  OQIM_ACTIVITIES,
  OQIM_DEFAULT_SETTINGS,
  type OqimActivity,
  type OqimSettings,
} from '@zornavo/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { ZoomIn, useReducedMotion } from 'react-native-reanimated';
import { isApiError } from '@/api/errors';
import { Cover } from '@/components/ui/Cover';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { useDownloads } from '@/lib/offline/downloads';
import { useCoverPalette } from '@/lib/coverPalette';
import { haptics } from '@/lib/haptics';
import { usePlayer, playerStore } from '@/player';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors, fonts } from '@/theme';
import { TABLET_MIN_SIDE } from '@/lib/responsive';
import { useOqimAccess } from './access';
import { oqimApi } from './api';
import { isOqimState, useOqim } from './core';
import { useOqimT } from './i18n';
import { ACTIVITY_ICONS } from './icons';
import { oqimSummary, relaxedText } from './labels';
import { runOqimReject } from './OqimActions';
import { DOWNLOADS_CONTEXT, isNetworkError, playOfflineMix, useOnline } from './offline';
import { OqimSheet } from './OqimSheet';
import { OqimSky } from './OqimSky';
import { oqim } from './runtime';

const shadow = {
  textShadowColor: 'rgba(0,0,0,0.55)',
  textShadowRadius: 10,
  textShadowOffset: { width: 0, height: 1 },
} as const;

const downloaded = (id: string) => useDownloads.getState().ids.includes(id);

/**
 * Bosh sahifa: "Mening to'lqinim" (web bilan bir xil). Fon ekran tepasidan boshlanadi — logo va salomlashuv (`header`)
 * shu fon ustida turadi. Markazda bitta oltin tugma; ijroda shu joyga trek muqovasi chiqadi (ustida pauza), qolgan
 * joylashuv o'zgarmaydi. Internet bo'lmasa, tugma yuklab olingan qo'shiqlarni aralash ijro etadi.
 * Trek nomi takrorlanmaydi — u pastdagi mini-pleyerda.
 */
export function OqimHero({ header }: { header?: ReactNode }) {
  const t = useOqimT();
  const qc = useQueryClient();
  const { width } = useWindowDimensions();
  const stage = width < 360 ? 160 : width >= TABLET_MIN_SIDE ? 240 : 192;
  const [centerY, setCenterY] = useState(0);
  const [contentY, setContentY] = useState(0);
  const access = useOqimAccess();
  const { settings, relaxed, starting, sessionId } = useOqim();
  const offline = !useOnline() && access.authed;
  const downloadCount = useDownloads((s) => s.ids.length);
  // Internet yo'q: shu tugma yuklab olinganlarni boshqaradi, shuning uchun ularning navbati ham "faol" hisoblanadi.
  const mixing = usePlayer(
    (s) => s.playSource === 'library' && s.contextId === DOWNLOADS_CONTEXT && s.queue.length > 0,
  );
  const waving = usePlayer((s) => isOqimState(s) && s.queue.length > 0);
  const active = waving || (offline && mixing);
  const playing = usePlayer((s) => s.status === 'playing') && active;
  const track = usePlayer((s) => (active ? (s.queue[s.index] ?? null) : null));
  const cover = useCoverPalette(track?.coverUrl);
  const [sheet, setSheet] = useState(false);
  const [noMatch, setNoMatch] = useState(false);
  const loading = access.loading && !offline;
  const locked = access.authed && !offline && !loading && !access.canPlay;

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
  const beginOffline = async () => {
    const status = await playOfflineMix();
    if (status !== 'ok')
      toast({
        message: t(status === 'expired' ? 'offlineExpired' : 'offlineEmpty'),
        tone: 'error',
      });
  };
  const begin = async (s: OqimSettings) => {
    if (useAuth.getState().status !== 'authed') return requireLogin();
    setNoMatch(false);
    try {
      const r = await oqim.start(s);
      if (r.count === 0) setNoMatch(true);
    } catch (e) {
      if (isApiError(e) && e.code === 'PREMIUM_REQUIRED') router.push('/premium');
      else if (isNetworkError(e)) await beginOffline();
      else toast({ message: t('startError'), tone: 'error' });
    }
  };
  const onMain = () => {
    if (locked) return router.push('/premium');
    // Tarmoqdan kelayotgan trek internetsiz davom eta olmaydi — yuklab olinganlarga o'tiladi.
    const stuck = offline && !playing && !(track && downloaded(track.id));
    if (active && !stuck) return void playerStore.getState().togglePlay();
    if (offline) return void beginOffline();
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
  // Tanlangan mashg'ulot gorizontal qatorda ko'rinib tursin.
  const chipRow = useRef<ComponentRef<typeof ScrollView>>(null);
  const chipX = useRef<Partial<Record<OqimActivity, number>>>({});
  useEffect(() => {
    const x = effective.activity ? chipX.current[effective.activity] : undefined;
    if (x !== undefined) chipRow.current?.scrollTo({ x: Math.max(0, x - 90), animated: true });
  }, [effective.activity]);
  const reduce = useReducedMotion();
  // Nom kichik telefonda ham bitta qatorda turadi.
  const titleSize = Math.min(48, Math.max(30, Math.round(width * 0.106)));
  const label = locked ? t('locked') : active ? (playing ? t('pause') : t('resume')) : t('play');

  return (
    <View style={styles.hero} testID="oqim-hero">
      <OqimSky
        skyKey={skyKey}
        cover={track ? cover.color : null}
        playing={playing}
        paused={active && !playing}
        centerY={contentY + centerY}
      />
      {header}
      <View style={styles.content} onLayout={(e) => setContentY(e.nativeEvent.layout.y)}>
        <View
          style={[styles.stageRow, { minHeight: stage }]}
          onLayout={(e) => setCenterY(e.nativeEvent.layout.y + e.nativeEvent.layout.height / 2)}
          accessibilityLabel={t('actionsLabel')}
        >
          <View style={styles.side}>
            {waving && !offline ? (
              <GlassIcon
                icon="thumbs-down-outline"
                label={t('dislike')}
                onPress={() => runOqimReject('dislike', access.canTune)}
                testID="oqim-card-dislike"
              />
            ) : null}
          </View>
          {/* Balandlik doimiy: tugma o'rniga muqova chiqqanda pastdagi matn va tugmalar sakramaydi. */}
          <View style={[styles.stage, { width: stage, height: stage }]}>
            {active && track ? (
              <Animated.View
                key={track.id}
                entering={reduce ? undefined : ZoomIn.duration(300)}
                style={[StyleSheet.absoluteFill, styles.coverShadow]}
                testID="oqim-cover"
              >
                <Cover uri={track.coverUrl} size={stage} radius={26} />
              </Animated.View>
            ) : null}
            <PressableScale
              onPress={onMain}
              disabled={starting || loading}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ busy: starting, selected: active ? playing : undefined }}
              style={[styles.orb, active ? styles.orbSmall : styles.orbBig]}
              testID="oqim-play"
            >
              <LinearGradient
                colors={['#fde047', '#f5b800']}
                style={[StyleSheet.absoluteFill, styles.orbFill]}
              />
              {starting ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Icon
                  name={locked ? 'lock-closed' : playing ? 'pause' : 'play'}
                  size={active ? 34 : locked ? 40 : 54}
                  color={colors.onAccent}
                  style={!locked && !playing ? styles.playNudge : undefined}
                />
              )}
            </PressableScale>
          </View>
          <View style={styles.side}>
            {active ? (
              <GlassIcon
                icon="play-skip-forward"
                label={t('next')}
                onPress={() => {
                  haptics.tap();
                  void playerStore.getState().next({ userInitiated: true });
                }}
                testID="oqim-card-next"
              />
            ) : null}
          </View>
        </View>
        <View style={styles.idle}>
          <Text
            accessibilityRole="header"
            style={[styles.title, { fontSize: titleSize, lineHeight: titleSize * 1.12 }, shadow]}
            maxFontSizeMultiplier={1.2}
          >
            {t('title')}
          </Text>
          {locked ? (
            <>
              <Text variant="body" color="rgba(255,255,255,0.92)" style={[styles.center, shadow]}>
                {t('lockedHint')}
              </Text>
              <PressableScale
                onPress={() => router.push('/premium')}
                accessibilityRole="link"
                style={styles.premium}
                testID="oqim-premium-cta"
              >
                <Text variant="label" color={colors.accent}>
                  {t('getPremium')}
                </Text>
              </PressableScale>
            </>
          ) : offline ? (
            <PressableScale
              onPress={() => router.push('/playlist/downloads')}
              accessibilityRole="link"
              style={styles.tune}
              testID="oqim-offline"
            >
              <Icon name="cloud-offline-outline" size={18} color={colors.accent} />
              <Text variant="bodyStrong" color="#fff" numberOfLines={1} style={styles.shrink}>
                {downloadCount ? `${t('offlineSource')} · ${downloadCount}` : t('offlineSource')}
              </Text>
            </PressableScale>
          ) : (
            <PressableScale
              onPress={() => (access.authed ? setSheet(true) : requireLogin())}
              accessibilityRole="button"
              accessibilityLabel={chips.length ? `${t('tune')}: ${chips.join(', ')}` : t('tune')}
              style={styles.tune}
              testID="oqim-tune"
            >
              <Icon
                name={access.canTune ? 'options-outline' : 'lock-closed'}
                size={18}
                color={colors.accent}
              />
              {/* Filtr tanlangan bo'lsa, tugmaning o'zida ko'rinadi: "Sport · Energik". */}
              <Text variant="bodyStrong" color="#fff" numberOfLines={1} style={styles.shrink}>
                {chips.length ? chips.join(' · ') : t('tune')}
              </Text>
            </PressableScale>
          )}
        </View>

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
              ref={chipRow}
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
                    onLayout={(e) => {
                      chipX.current[a] = e.nativeEvent.layout.x;
                    }}
                    onPress={() => {
                      haptics.tap();
                      pickActivity(a);
                    }}
                    disabled={starting || offline}
                    accessibilityRole="button"
                    accessibilityLabel={t(`activity.${a}`)}
                    accessibilityState={{ selected: on }}
                    style={[styles.chip, on && styles.chipOn, offline && styles.off]}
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
  icon: 'thumbs-down-outline' | 'play-skip-forward';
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
  hero: { marginBottom: 8, backgroundColor: colors.bg },
  content: { paddingTop: 4, paddingBottom: 12 },
  stageRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16 },
  side: { width: 48, alignItems: 'center' },
  stage: { alignItems: 'center', justifyContent: 'center' },
  coverShadow: { borderRadius: 26, boxShadow: '0 20px 44px rgba(0,0,0,0.6)' },
  orb: { alignItems: 'center', justifyContent: 'center', borderRadius: 60 },
  orbBig: {
    width: 116,
    height: 116,
    boxShadow: '0 16px 44px rgba(0,0,0,0.45), 0 0 60px rgba(250,204,21,0.45)',
  },
  orbSmall: { width: 72, height: 72, boxShadow: '0 10px 26px rgba(0,0,0,0.5)' },
  orbFill: { borderRadius: 60 },
  playNudge: { marginLeft: 5 },
  idle: { alignItems: 'center', paddingHorizontal: 16, marginTop: 18, gap: 14 },
  title: { fontFamily: fonts.black, letterSpacing: -1.6, color: '#fff', textAlign: 'center' },
  center: { textAlign: 'center' },
  shrink: { flexShrink: 1 },
  premium: { minHeight: 44, justifyContent: 'center' },
  tune: {
    minHeight: 48,
    maxWidth: '100%',
    paddingHorizontal: 22,
    paddingVertical: 8,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    ...glass,
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  glassIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    ...glass,
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  bottom: { paddingTop: 22, gap: 10 },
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
  off: { opacity: 0.4 },
  chipOn: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
    boxShadow: '0 6px 20px rgba(250,204,21,0.35)',
  },
});
