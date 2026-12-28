import { oqimSky, skyKeyOf } from '@zornavo/brand';
import {
  OQIM_ACTIVITIES,
  OQIM_DEFAULT_SETTINGS,
  OQIM_FAMILIARITY,
  OQIM_LANGUAGES,
  OQIM_MOODS,
  type OqimActivity,
  type OqimSettings,
} from '@zornavo/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { haptics } from '@/lib/haptics';
import { colors, fonts } from '@/theme';
import { useOqimT } from './i18n';
import { ACTIVITY_ICONS, FAMILIARITY_ICONS, LANGUAGE_ICONS, MOOD_ICONS } from './icons';
import { oqimSummary } from './labels';
import { OqimSky } from './OqimSky';

function Card({
  label,
  icon,
  selected,
  disabled,
  onPress,
}: {
  label: string;
  icon: IconName | { text: string };
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const fg = selected ? colors.onAccent : colors.text;
  return (
    <PressableScale
      onPress={
        disabled
          ? undefined
          : () => {
              haptics.tap();
              onPress();
            }
      }
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected, disabled }}
      accessibilityLabel={label}
      style={[styles.card, selected && styles.cardOn, disabled && styles.off]}
    >
      <View style={[styles.cardIcon, selected && styles.cardIconOn]}>
        {typeof icon === 'string' ? (
          <Icon name={icon} size={16} color={fg} />
        ) : (
          <Text style={[styles.badge, { color: fg }]}>{icon.text}</Text>
        )}
      </View>
      <Text
        variant="caption"
        color={selected ? colors.text : colors.textSecondary}
        numberOfLines={1}
        style={styles.cardLabel}
        maxFontSizeMultiplier={1.2}
      >
        {label}
      </Text>
    </PressableScale>
  );
}

function Tile({
  activity,
  label,
  selected,
  disabled,
  onPress,
}: {
  activity: OqimActivity;
  label: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const p = oqimSky[activity];
  return (
    <PressableScale
      onPress={
        disabled
          ? undefined
          : () => {
              haptics.tap();
              onPress();
            }
      }
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected, disabled }}
      accessibilityLabel={label}
      style={[styles.tile, selected && styles.tileOn, disabled && styles.off]}
    >
      <LinearGradient
        colors={[p.glow, p.wave, p.base]}
        locations={[0, 0.55, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.6)']}
        locations={[0.3, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.tileIcon}>
        <Icon name={ACTIVITY_ICONS[activity]} size={16} color="#fff" />
      </View>
      <Text
        variant="label"
        color="#fff"
        numberOfLines={1}
        style={styles.tileLabel}
        maxFontSizeMultiplier={1.2}
      >
        {label}
      </Text>
      {selected ? (
        <View style={styles.check}>
          <Icon name="checkmark" size={13} color={colors.onAccent} />
        </View>
      ) : null}
    </PressableScale>
  );
}

/** To'lqin sozlamalari (pastki panel): jonli kayfiyat ko'rinishi, rangli mashg'ulot plitkalari, ikonkali kartalar; `canTune: false` — chiplar qulflangan + Premium taklifi. */
export function OqimSheet({
  visible,
  onClose,
  canTune,
  initial,
  onApply,
}: {
  visible: boolean;
  onClose: () => void;
  canTune: boolean;
  initial: OqimSettings;
  onApply: (s: OqimSettings) => void;
}) {
  const t = useOqimT();
  const [s, setS] = useState<OqimSettings>(initial);
  // Ochilganda joriy tanlovdan boshlanadi (render vaqtida holatni moslash — effektsiz).
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setS(canTune ? initial : OQIM_DEFAULT_SETTINGS);
  }
  const locked = !canTune;
  const toggle = (k: 'moods' | 'languages', v: string) =>
    setS((p) => ({
      ...p,
      [k]: (p[k] as string[]).includes(v)
        ? (p[k] as string[]).filter((x) => x !== v)
        : [...p[k], v],
    }));
  const header = (key: string, value?: string) => (
    <View style={styles.groupHead}>
      <Text variant="overline" color={colors.textMuted} accessibilityRole="header">
        {t(`groups.${key}`)}
      </Text>
      {value ? (
        <Text variant="caption" color={colors.textSecondary}>
          {value}
        </Text>
      ) : null}
    </View>
  );
  const cards = (
    items: readonly string[],
    selected: (v: string) => boolean,
    press: (v: string) => void,
    prefix: string,
    icons: Record<string, IconName | { text: string }>,
  ) => (
    <View style={styles.cards}>
      {items.map((v) => (
        <Card
          key={v}
          label={t(`${prefix}.${v}`)}
          icon={icons[v]!}
          selected={selected(v)}
          disabled={locked}
          onPress={() => press(v)}
        />
      ))}
    </View>
  );
  const skyKey = skyKeyOf(s.activity);
  const summary = oqimSummary(s, t);
  return (
    <BottomSheet visible={visible} onClose={onClose} scrollable={false}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.body} testID="oqim-sheet">
        <Text variant="heading" accessibilityRole="header">
          {t('settingsTitle')}
        </Text>
        <Text variant="caption" color={colors.textSecondary} style={styles.hint}>
          {t('settingsHint')}
        </Text>
        {locked ? (
          <View style={styles.locked} testID="oqim-tune-locked">
            <Icon name="lock-closed" size={16} color={colors.accent} />
            <View style={styles.flex}>
              <Text variant="caption">{t('lockedTune')}</Text>
              <PressableScale
                onPress={() => {
                  onClose();
                  router.push('/premium');
                }}
                accessibilityRole="link"
              >
                <Text variant="label" color={colors.accent} style={styles.cta}>
                  {t('getPremium')}
                </Text>
              </PressableScale>
            </View>
          </View>
        ) : null}
        <View style={styles.preview} testID="oqim-preview">
          <OqimSky skyKey={skyKey} playing paused={false} />
          <View style={styles.previewText}>
            <Text variant="overline" color="rgba(255,255,255,0.9)">
              {t('preview')}
            </Text>
            <Text variant="heading" accessibilityLiveRegion="polite">
              {t(`palette.${skyKey}`)}
            </Text>
            {summary.length ? (
              <Text variant="caption" color="rgba(255,255,255,0.9)" numberOfLines={1}>
                {summary.join(' · ')}
              </Text>
            ) : null}
          </View>
        </View>
        <View style={styles.group}>
          {header('activity', s.activity ? t(`activity.${s.activity}`) : t('any'))}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tiles}
            style={styles.tilesWrap}
          >
            {OQIM_ACTIVITIES.map((a) => (
              <Tile
                key={a}
                activity={a}
                label={t(`activity.${a}`)}
                selected={s.activity === a}
                disabled={locked}
                onPress={() => setS((p) => ({ ...p, activity: p.activity === a ? null : a }))}
              />
            ))}
          </ScrollView>
        </View>
        <View style={styles.group}>
          {header('familiarity', t(`familiarity.${s.familiarity}`))}
          {cards(
            OQIM_FAMILIARITY,
            (v) => s.familiarity === v,
            (v) => setS((p) => ({ ...p, familiarity: v as OqimSettings['familiarity'] })),
            'familiarity',
            FAMILIARITY_ICONS,
          )}
        </View>
        <View style={styles.group}>
          {header('mood')}
          {cards(
            OQIM_MOODS,
            (v) => (s.moods as string[]).includes(v),
            (v) => toggle('moods', v),
            'mood',
            MOOD_ICONS,
          )}
        </View>
        <View style={styles.group}>
          {header('language')}
          {cards(
            OQIM_LANGUAGES,
            (v) => (s.languages as string[]).includes(v),
            (v) => toggle('languages', v),
            'language',
            LANGUAGE_ICONS,
          )}
        </View>
      </ScrollView>
      {/* Tugmalar doim ko'rinadi — faqat filtrlar aylanadi. */}
      <View style={styles.actions}>
        <Button
          title={t('reset')}
          kind="ghost"
          size="sm"
          disabled={locked}
          onPress={() => setS(OQIM_DEFAULT_SETTINGS)}
        />
        <Button title={t('apply')} onPress={() => onApply(s)} testID="oqim-apply" />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  scroll: { flexShrink: 1 },
  body: { paddingHorizontal: 20, paddingBottom: 8 },
  hint: { marginTop: 4 },
  preview: {
    marginTop: 14,
    height: 84,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: colors.bg,
  },
  previewText: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 14,
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  group: { marginTop: 16, gap: 8 },
  groupHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  tilesWrap: { marginHorizontal: -20 },
  tiles: { paddingHorizontal: 20, paddingVertical: 2, gap: 8 },
  tile: {
    width: 94,
    height: 100,
    borderRadius: 16,
    padding: 8,
    overflow: 'hidden',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  tileOn: { borderColor: colors.accent, boxShadow: `inset 0 0 0 1px ${colors.accent}` },
  tileIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLabel: { fontSize: 12, lineHeight: 16, letterSpacing: -0.1 },
  check: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cards: { flexDirection: 'row', gap: 6 },
  card: {
    flex: 1,
    minHeight: 66,
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  cardOn: { borderColor: colors.accent, backgroundColor: 'rgba(250,204,21,0.1)' },
  cardIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  cardIconOn: { backgroundColor: colors.accent },
  cardLabel: { fontSize: 11.5 },
  badge: { fontFamily: fonts.black, fontSize: 11 },
  off: { opacity: 0.5 },
  locked: {
    marginTop: 14,
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(250,204,21,0.3)',
    backgroundColor: 'rgba(250,204,21,0.08)',
  },
  flex: { flex: 1 },
  cta: { marginTop: 4 },
  actions: {
    paddingTop: 12,
    paddingHorizontal: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
