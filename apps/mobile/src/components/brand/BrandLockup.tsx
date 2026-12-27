import { brand } from '@zornavo/brand';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { ZornavoMark } from '../ui/ZornavoMark';

/**
 * ZoʻrNavo gorizontal lockupi: belgi (48 pt) + tasdiqlangan "ZOʻRNAVO" yozuvi (`wordmark-lg.png`, bosh harf 23 pt ≈ 0.47 ×
 * belgi). Rastrlar `packages/brand/scripts/build-logo-assets.py` bilan yaratiladi — shakl o'zgartirilmaydi, `ʻ` oltin.
 * Ekran o'quvchi uchun bitta rasm: `brand.name`.
 */
export function BrandLockup({
  style,
  testID = 'brand-lockup',
}: {
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  return (
    <View
      style={[styles.row, style]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={brand.name}
      testID={testID}
    >
      <ZornavoMark size={48} />
      <Image
        source={require('../../../assets/brand/wordmark-lg.png')}
        style={styles.wordmark}
        resizeMode="contain"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 11 },
  wordmark: { width: 150, height: 23 },
});
