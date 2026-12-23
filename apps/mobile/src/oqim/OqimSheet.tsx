import { OQIM_ACTIVITIES, OQIM_DEFAULT_SETTINGS, OQIM_FAMILIARITY, OQIM_LANGUAGES, OQIM_MOODS, type OqimSettings } from '@zornavo/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { colors, HIT } from '@/theme';
import { useOqimT } from './i18n';

function Chip({ label, selected, disabled, onPress }: { label: string; selected: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <PressableScale
      onPress={disabled ? undefined : onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected, disabled }}
      accessibilityLabel={label}
      style={[styles.chip, selected && styles.chipOn, disabled && styles.chipOff]}
    >
      {selected ? <Icon name="checkmark" size={14} color={colors.accent} /> : null}
      <Text variant="label" color={selected ? colors.accent : colors.textSecondary}>
        {label}
      </Text>
    </PressableScale>
  );
}

/** To'lqin sozlamalari (pastki panel): 4 guruh chip; `canTune: false` — chiplar qulflangan + Premium taklifi. */
export function OqimSheet({ visible, onClose, canTune, initial, onApply }: { visible: boolean; onClose: () => void; canTune: boolean; initial: OqimSettings; onApply: (s: OqimSettings) => void }) {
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
    setS((p) => ({ ...p, [k]: (p[k] as string[]).includes(v) ? (p[k] as string[]).filter((x) => x !== v) : [...p[k], v] }));
  const group = (key: string, items: readonly string[], selected: (v: string) => boolean, press: (v: string) => void, prefix: string) => (
    <View style={styles.group} key={key}>
      <Text variant="overline" color={colors.textMuted} accessibilityRole="header">
        {t(`groups.${key}`)}
      </Text>
      <View style={styles.chips}>
        {items.map((v) => (
          <Chip key={v} label={t(`${prefix}.${v}`)} selected={selected(v)} disabled={locked} onPress={() => press(v)} />
        ))}
      </View>
    </View>
  );
  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <ScrollView contentContainerStyle={styles.body} testID="oqim-sheet">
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
        {group('activity', OQIM_ACTIVITIES, (v) => s.activity === v, (v) => setS((p) => ({ ...p, activity: p.activity === v ? null : (v as OqimSettings['activity']) })), 'activity')}
        {group('familiarity', OQIM_FAMILIARITY, (v) => s.familiarity === v, (v) => setS((p) => ({ ...p, familiarity: v as OqimSettings['familiarity'] })), 'familiarity')}
        {group('mood', OQIM_MOODS, (v) => (s.moods as string[]).includes(v), (v) => toggle('moods', v), 'mood')}
        {group('language', OQIM_LANGUAGES, (v) => (s.languages as string[]).includes(v), (v) => toggle('languages', v), 'language')}
        <View style={styles.actions}>
          <Button title={t('reset')} kind="ghost" size="sm" disabled={locked} onPress={() => setS(OQIM_DEFAULT_SETTINGS)} />
          <Button title={t('apply')} onPress={() => onApply(s)} testID="oqim-apply" />
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, paddingBottom: 8 },
  hint: { marginTop: 4 },
  group: { marginTop: 18, gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: HIT - 8, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  chipOn: { borderColor: colors.accent, backgroundColor: 'rgba(250,204,21,0.14)' },
  chipOff: { opacity: 0.5 },
  locked: { marginTop: 14, flexDirection: 'row', gap: 10, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(250,204,21,0.3)', backgroundColor: 'rgba(250,204,21,0.08)' },
  flex: { flex: 1 },
  cta: { marginTop: 4 },
  actions: { marginTop: 24, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
