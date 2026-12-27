import { EQ_BANDS_HZ, EQ_PRESET_GAINS, EQ_PRESET_LIST, type EqPresetId } from '@zornavo/shared';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { StackScreen } from '@/components/StackScreen';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import type { AudioFxCapabilities } from '@/features/audioFx';
import { audioFx, usePlayer } from '@/player';
import { useSettings } from '@/stores/settings';
import { colors, radius } from '@/theme';

const CROSSFADE_STEPS = [0, 2, 4, 6, 8, 10, 12] as const;
const MAX_DB = 6;

function formatHz(hz: number) {
  return hz >= 1000 ? `${hz / 1000}k` : String(hz);
}

/** Tanlangan presetning 5 polosasi (faqat ko'rsatish uchun). */
function PresetBars({ preset }: { preset: EqPresetId }) {
  const gains = EQ_PRESET_GAINS[preset];
  return (
    <View
      style={styles.bars}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {EQ_BANDS_HZ.map((hz, i) => {
        const g = gains[i]!;
        const h = Math.abs(g) / MAX_DB;
        return (
          <View key={hz} style={styles.barCol}>
            <View style={styles.barTrack}>
              <View style={[styles.barHalf, styles.barTop]}>
                {g > 0 ? <View style={[styles.barFill, { height: `${h * 100}%` }]} /> : null}
              </View>
              <View style={styles.barZero} />
              <View style={styles.barHalf}>
                {g < 0 ? (
                  <View style={[styles.barFill, styles.barNeg, { height: `${h * 100}%` }]} />
                ) : null}
              </View>
            </View>
            <Text variant="caption" style={styles.barLabel}>
              {formatHz(hz)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Audio effektlari: crossfade va 5 polosali ekvalayzer (web W22 sozlamalari bilan bir xil presetlar).
 * Imkoniyatlar qurilmaga qarab aniqlanadi (`features/audioFx.ts`): iOS'da EQ yo'q, web preview'da crossfade yo'q.
 */
export default function AudioEffectsScreen() {
  const { t } = useTranslation();
  const crossfadeSec = useSettings((s) => s.crossfadeSec);
  const setCrossfade = useSettings((s) => s.setCrossfade);
  const eqPreset = useSettings((s) => s.eqPreset);
  const setEqPreset = useSettings((s) => s.setEqPreset);
  // Ijro boshlanganda audio sessiya paydo bo'ladi: `player/index.ts` obunasi `audioFx.sync()` ni chaqiradi,
  // bu yerda faqat holat o'zgarganda qayta chiziladi va joriy imkoniyatlar o'qiladi.
  usePlayer((s) => s.status);
  const caps: AudioFxCapabilities = audioFx.capabilities();

  const eqNote = caps.eq
    ? null
    : caps.eqReason === 'no_session'
      ? t('audioFx.eqStartPlayback')
      : t(`audioFx.eqUnavailable_${caps.eqReason ?? 'platform'}`);
  const eqSelectable = caps.eq || caps.eqReason === 'no_session';

  return (
    <StackScreen title={t('audioFx.title')} fallback="/profile">
      <View style={styles.section}>
        <View style={styles.headRow}>
          <Text variant="subheading">{t('audioFx.crossfade')}</Text>
          <Text variant="caption" style={styles.value}>
            {crossfadeSec === 0 ? t('audioFx.off') : t('audioFx.seconds', { count: crossfadeSec })}
          </Text>
        </View>
        <Text variant="caption" style={styles.hint}>
          {caps.crossfade ? t('audioFx.crossfadeHint') : t('audioFx.crossfadeUnavailable')}
        </Text>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t('audioFx.crossfade')}
          style={styles.chips}
        >
          {CROSSFADE_STEPS.map((sec) => {
            const selected = sec === crossfadeSec;
            return (
              <Pressable
                key={sec}
                disabled={!caps.crossfade}
                onPress={() => setCrossfade(sec)}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: !caps.crossfade }}
                accessibilityLabel={
                  sec === 0 ? t('audioFx.off') : t('audioFx.seconds', { count: sec })
                }
                style={[styles.chip, selected && styles.chipOn, !caps.crossfade && styles.disabled]}
                testID={`crossfade-${sec}`}
              >
                <Text variant="caption" style={selected ? styles.chipTextOn : undefined}>
                  {sec === 0 ? t('audioFx.off') : t('audioFx.secondsShort', { count: sec })}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <View style={styles.headRow}>
          <Text variant="subheading">{t('audioFx.eq')}</Text>
          <Text variant="caption" style={styles.value}>
            {t(`audioFx.preset_${eqPreset}`)}
          </Text>
        </View>
        {eqNote ? (
          <View style={styles.note}>
            <Icon name="information-circle-outline" size={18} color={colors.textSecondary} />
            <Text variant="caption" style={styles.flex}>
              {eqNote}
            </Text>
          </View>
        ) : (
          <Text variant="caption" style={styles.hint}>
            {t('audioFx.eqHint')}
          </Text>
        )}
        <PresetBars preset={eqPreset} />
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t('audioFx.eq')}
          style={styles.grid}
        >
          {EQ_PRESET_LIST.map((p) => {
            const selected = p === eqPreset;
            return (
              <Pressable
                key={p}
                disabled={!eqSelectable}
                onPress={() => setEqPreset(p)}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: !eqSelectable }}
                style={[styles.preset, selected && styles.chipOn, !eqSelectable && styles.disabled]}
                testID={`eq-${p}`}
              >
                <Text variant="bodyStrong" style={selected ? styles.chipTextOn : undefined}>
                  {t(`audioFx.preset_${p}`)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </StackScreen>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 8,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  value: { color: colors.accent },
  hint: { marginTop: 4, color: colors.textSecondary },
  flex: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  chip: {
    minWidth: 48,
    minHeight: 40,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipOn: { borderColor: colors.accent, backgroundColor: 'rgba(250,204,21,0.10)' },
  chipTextOn: { color: colors.accent },
  disabled: { opacity: 0.45 },
  note: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    marginTop: 8,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  preset: {
    width: '48%',
    flexGrow: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bars: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
    paddingHorizontal: 8,
  },
  barCol: { alignItems: 'center', flex: 1 },
  barTrack: {
    height: 96,
    width: 10,
    borderRadius: 5,
    backgroundColor: colors.surfaceRaised,
    overflow: 'hidden',
  },
  barHalf: { flex: 1, justifyContent: 'flex-start' },
  barTop: { justifyContent: 'flex-end' },
  barZero: { height: 1, backgroundColor: colors.textMuted },
  barFill: { width: '100%', backgroundColor: colors.accent },
  barNeg: { opacity: 0.6 },
  barLabel: { marginTop: 6, color: colors.textMuted },
});
