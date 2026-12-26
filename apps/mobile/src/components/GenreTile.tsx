import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet } from 'react-native';
import type { IconName } from './ui/Icon';
import { Icon } from './ui/Icon';
import { PressableScale } from './ui/PressableScale';
import { Text } from './ui/Text';
import { radius } from '@/theme';

/** 320 dp da plitka 138 dp: bitta uzun so'z ("Kayfiyatlar") bo'linib ketmasligi uchun shrift 1.2 gacha kattalashadi. */
const TILE_MAX_SCALE = 1.2;

/** Janr / kayfiyat / bo'lim plitkasi (gradient fon + nom). */
export function GenreTile({
  name,
  colors: grad,
  width,
  onPress,
  icon = 'musical-notes',
  hint,
  height = 92,
}: {
  name: string;
  colors: readonly [string, string];
  width: number;
  onPress: () => void;
  icon?: IconName;
  hint?: string;
  height?: number;
}) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={hint ? `${name}. ${hint}` : name}
      accessibilityRole="link"
      style={{ width, minHeight: height }}
    >
      <LinearGradient colors={grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.tile}>
        <Text variant="subheading" numberOfLines={2} maxFontSizeMultiplier={TILE_MAX_SCALE}>
          {name}
        </Text>
        {hint ? (
          <Text
            variant="caption"
            color="rgba(255,255,255,0.85)"
            numberOfLines={2}
            maxFontSizeMultiplier={TILE_MAX_SCALE}
            style={width < 150 ? null : styles.hint}
          >
            {hint}
          </Text>
        ) : null}
        <Icon name={icon} size={44} color="rgba(255,255,255,0.22)" style={styles.icon} />
      </LinearGradient>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  // Balandlik — eng kam qiymat: katta shriftda matn kesilmaydi, qatordagi qo'shni plitka ham birga cho'ziladi.
  tile: { flexGrow: 1, borderRadius: radius.md, padding: 12, overflow: 'hidden' },
  hint: { maxWidth: '78%' },
  icon: { position: 'absolute', right: -4, bottom: -6, transform: [{ rotate: '18deg' }] },
});
