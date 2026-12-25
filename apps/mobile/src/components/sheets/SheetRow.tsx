import { StyleSheet, View } from 'react-native';
import { Icon, type IconName } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { colors } from '@/theme';

export function SheetRow({
  icon,
  label,
  hint,
  onPress,
  selected,
  destructive,
  disabled,
  trailing,
  testID,
}: {
  icon?: IconName;
  label: string;
  hint?: string;
  onPress: () => void;
  selected?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  /** O'ng tomondagi qo'shimcha belgi (masalan, "Premium bilan" qulfi). */
  trailing?: string;
  testID?: string;
}) {
  return (
    <PressableScale
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      scaleTo={0.98}
      style={[styles.row, disabled ? styles.disabled : null]}
      accessibilityRole={selected === undefined ? 'button' : 'radio'}
      accessibilityState={selected === undefined ? { disabled } : { selected, disabled }}
      accessibilityLabel={[label, hint, trailing].filter(Boolean).join(', ')}
    >
      {icon ? (
        <Icon name={icon} size={22} color={destructive ? colors.error : colors.textSecondary} />
      ) : null}
      <View style={styles.text}>
        <Text variant="bodyStrong" color={destructive ? colors.error : colors.text}>
          {label}
        </Text>
        {hint ? <Text variant="caption">{hint}</Text> : null}
      </View>
      {trailing ? (
        <View style={styles.trailing}>
          <Icon name="lock-closed" size={14} color={colors.accent} />
          <Text variant="caption" color={colors.accent}>
            {trailing}
          </Text>
        </View>
      ) : null}
      {selected ? <Icon name="checkmark" size={22} color={colors.accent} /> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    minHeight: 52,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  text: { flex: 1, gap: 2 },
  disabled: { opacity: 0.55 },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
