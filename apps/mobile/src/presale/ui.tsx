import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { colors, radius } from '@/theme';
import { countdownParts } from './api';
import { usePresaleT } from './i18n';

/** Joriy vaqt (soniyada bir yangilanadi). */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function Countdown({ premiereAt, now }: { premiereAt: string; now: number }) {
  const { t } = usePresaleT();
  const p = countdownParts(premiereAt, now);
  if (!p) return null;
  const cells: [number, string][] = [
    [p.d, t('units.d')],
    [p.h, t('units.h')],
    [p.m, t('units.m')],
    [p.s, t('units.s')],
  ];
  return (
    <View
      accessibilityRole="timer"
      accessibilityLabel={`${t('premiereIn')} ${cells.map(([v, u]) => `${v} ${u}`).join(' ')}`}
    >
      <Text variant="overline" style={styles.center}>
        {t('premiereIn')}
      </Text>
      <View style={styles.cells}>
        {cells.map(([v, u]) => (
          <View key={u} style={styles.cell}>
            <Text variant="title" color={colors.accent}>
              {String(v).padStart(2, '0')}
            </Text>
            <Text variant="caption">{u}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      hitSlop={{ top: 2, bottom: 2 }}
      style={[styles.chip, selected && styles.chipOn]}
    >
      <Text variant="label" color={selected ? colors.onAccent : colors.text}>
        {label}
      </Text>
    </PressableScale>
  );
}

export type PayMoreChoice = { multiplier?: number; custom?: number } | null;

export function PayMoreChips({
  multipliers,
  value,
  onChange,
}: {
  multipliers: number[];
  value: PayMoreChoice;
  onChange: (v: PayMoreChoice) => void;
}) {
  const { t } = usePresaleT();
  const customOn = value !== null && value.multiplier === undefined;
  return (
    <View style={styles.block}>
      <Text variant="label">{t('payMore')}</Text>
      <View style={styles.row}>
        {multipliers.map((m) => (
          <Chip
            key={m}
            label={`×${m}`}
            selected={value?.multiplier === m}
            onPress={() => onChange(value?.multiplier === m ? null : { multiplier: m })}
          />
        ))}
        <Chip
          label={t('custom')}
          selected={customOn}
          onPress={() => onChange(customOn ? null : { custom: 0 })}
        />
      </View>
      {customOn ? (
        <TextInput
          keyboardType="number-pad"
          placeholder={t('customPlaceholder')}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('customPlaceholder')}
          value={value.custom ? String(value.custom) : ''}
          onChangeText={(s) => onChange({ custom: Number(s.replace(/\D/g, '')) || 0 })}
          style={styles.input}
          maxLength={9}
        />
      ) : null}
      <Text variant="caption">{t('payMoreHint')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  cells: { flexDirection: 'row', justifyContent: 'center', gap: 10, marginTop: 8 },
  cell: {
    minWidth: 64,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  block: { gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 16,
    minHeight: 40,
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  input: {
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    color: colors.text,
    paddingHorizontal: 12,
    fontSize: 16,
  },
});
