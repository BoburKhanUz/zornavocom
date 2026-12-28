import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, HIT, radius } from '@/theme';
import { Icon, type IconName } from './Icon';
import { PressableScale } from './PressableScale';
import { Text } from './Text';

type Kind = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps {
  title: string;
  onPress?: () => void;
  kind?: Kind;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  size?: 'md' | 'lg' | 'sm';
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  testID?: string;
  fullWidth?: boolean;
}

export function Button({
  title,
  onPress,
  kind = 'primary',
  icon,
  loading,
  disabled,
  size = 'md',
  style,
  accessibilityLabel,
  testID,
  fullWidth,
}: ButtonProps) {
  const fg = kind === 'primary' ? colors.onAccent : kind === 'danger' ? colors.error : colors.text;
  const height = size === 'lg' ? 54 : size === 'sm' ? HIT : 48;
  return (
    <PressableScale
      testID={testID}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={[
        styles.base,
        { minHeight: height, paddingHorizontal: size === 'sm' ? 16 : 24 },
        kind === 'primary' && styles.primary,
        kind === 'secondary' && styles.secondary,
        kind === 'danger' && styles.secondary,
        fullWidth && styles.full,
        (disabled || loading) && kind === 'primary' && styles.primaryDisabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.row}>
          {icon ? <Icon name={icon} size={size === 'sm' ? 16 : 20} color={fg} /> : null}
          <Text
            variant="label"
            color={fg}
            style={[styles.text, size === 'lg' && styles.lgText]}
            numberOfLines={2}
          >
            {title}
          </Text>
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingVertical: 6,
  },
  full: { alignSelf: 'stretch' },
  primary: { backgroundColor: colors.accent },
  primaryDisabled: { backgroundColor: '#5c5228' },
  secondary: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' },
  // Tor joyda (320 dp, katta shrift, uzun tarjima) yozuv kesilmaydi — ikkinchi qatorga o'tadi, tugma balandlashadi.
  text: { flexShrink: 1, textAlign: 'center' },
  // Qator balandligi 18 bo'lsa g/q/y harflarining pasti kesiladi.
  lgText: { fontSize: 16, lineHeight: 20 },
});
