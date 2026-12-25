import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { colors, HIT } from '@/theme';
import { Icon, type IconName } from './Icon';
import { PressableScale } from './PressableScale';

export interface IconButtonProps {
  icon: IconName;
  /** Ekran o'quvchi uchun majburiy. */
  label: string;
  onPress?: () => void;
  size?: number;
  color?: string;
  disabled?: boolean;
  selected?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Tugma ichidagi maydon (kamida 44). */
  box?: number;
  testID?: string;
  onLongPress?: () => void;
}

export function IconButton({
  icon,
  label,
  onPress,
  size = 24,
  color = colors.text,
  disabled,
  selected,
  style,
  box = HIT,
  testID,
  onLongPress,
}: IconButtonProps) {
  return (
    <PressableScale
      testID={testID}
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={Math.max(0, (HIT - box) / 2)}
      scaleTo={0.88}
      style={[
        styles.btn,
        { width: Math.max(box, HIT), height: Math.max(box, HIT), opacity: disabled ? 0.4 : 1 },
        style,
      ]}
    >
      <Icon name={icon} size={size} color={color} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  btn: { alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
});
