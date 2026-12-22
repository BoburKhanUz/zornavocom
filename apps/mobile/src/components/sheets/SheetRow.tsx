import { StyleSheet, View } from 'react-native';
import { Icon, type IconName } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { colors } from '@/theme';

export function SheetRow({ icon, label, hint, onPress, selected, destructive }: { icon?: IconName; label: string; hint?: string; onPress: () => void; selected?: boolean; destructive?: boolean }) {
  return (
    <PressableScale onPress={onPress} scaleTo={0.98} style={styles.row} accessibilityRole={selected === undefined ? 'button' : 'radio'} accessibilityState={selected === undefined ? undefined : { selected }}>
      {icon ? <Icon name={icon} size={22} color={destructive ? colors.error : colors.textSecondary} /> : null}
      <View style={styles.text}>
        <Text variant="bodyStrong" color={destructive ? colors.error : colors.text}>
          {label}
        </Text>
        {hint ? <Text variant="caption">{hint}</Text> : null}
      </View>
      {selected ? <Icon name="checkmark" size={22} color={colors.accent} /> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, paddingHorizontal: 20, paddingVertical: 8 },
  text: { flex: 1, gap: 2 },
});
