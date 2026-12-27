import { Image, type ImageStyle, type StyleProp } from 'react-native';

/**
 * ZoʻrNavo belgisi (oq lenta "Z" + oltin "Play") — tasdiqlangan logotip.
 * Rastr: `assets/brand/mark.png` (@2x/@3x), `packages/brand/scripts/build-logo-assets.py` yaratadi.
 * Shakl o'zgartirilmaydi, ichiga boshqa element qo'shilmaydi; to'q fon uchun.
 */
export function ZornavoMark({
  size = 40,
  style,
  accessibilityLabel,
}: {
  size?: number;
  style?: StyleProp<ImageStyle>;
  accessibilityLabel?: string;
}) {
  return (
    <Image
      source={require('../../../assets/brand/mark.png')}
      style={[{ width: size, height: size }, style]}
      resizeMode="contain"
      accessible={!!accessibilityLabel}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityLabel ? 'image' : undefined}
    />
  );
}
