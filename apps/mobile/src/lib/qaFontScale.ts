import {
  Platform,
  StyleSheet,
  useWindowDimensions,
  type StyleProp,
  type TextStyle,
} from 'react-native';
import { env } from './env';

/**
 * Mobil QA (scripts/mobile-qa): react-native-web tizim shrifti o'lchamini (iOS Dynamic Type / Android "Shrift o'lchami")
 * qo'llamaydi, shuning uchun brauzerdagi audit 120% / 150% ni o'zi simulyatsiya qiladi: `localStorage['zv-mock-font-scale']`.
 * Faqat web + mock rejimida ishlaydi; native'da va haqiqiy API bilan doim 1 (shriftni tizimning o'zi kattalashtiradi).
 */
export const FONT_SCALE_KEY = 'zv-mock-font-scale';

function read(): number {
  if (Platform.OS !== 'web' || !env.useMocks) return 1;
  try {
    const g = globalThis as { localStorage?: { getItem(k: string): string | null } };
    const v = Number(g.localStorage?.getItem(FONT_SCALE_KEY));
    return v >= 1 && v <= 3 ? v : 1;
  } catch {
    return 1;
  }
}

const SCALE = read();

/** Maket hisobi uchun shrift ko'paytmasi: native'da tizimniki, brauzer auditida — simulyatsiya qilingani. */
export function useFontScale(): number {
  return Math.max(useWindowDimensions().fontScale, SCALE);
}

/** `null` — o'zgarish shart emas. `cap` — `maxFontSizeMultiplier` (React Native bilan bir xil cheklash). */
export function qaFontScaleStyle(
  style: StyleProp<TextStyle>,
  cap: number | null | undefined,
  scale = SCALE,
): TextStyle | null {
  const k = cap ? Math.min(scale, cap) : scale;
  if (k <= 1) return null;
  const { fontSize, lineHeight } = StyleSheet.flatten(style) ?? {};
  return {
    ...(typeof fontSize === 'number' ? { fontSize: fontSize * k } : null),
    ...(typeof lineHeight === 'number' ? { lineHeight: lineHeight * k } : null),
  };
}
