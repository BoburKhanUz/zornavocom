import { Text as RNText, type TextProps, StyleSheet } from 'react-native';
import { colors, fonts } from '@/theme';
import { qaFontScaleStyle } from '@/lib/qaFontScale';

export type TextVariant = Variant;

type Variant =
  | 'display'
  | 'title'
  | 'heading'
  | 'subheading'
  | 'body'
  | 'bodyStrong'
  | 'caption'
  | 'label'
  | 'overline';

const variants = StyleSheet.create({
  display: {
    fontFamily: fonts.black,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.6,
    color: colors.text,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.4,
    color: colors.text,
  },
  heading: {
    fontFamily: fonts.bold,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.2,
    color: colors.text,
  },
  subheading: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22, color: colors.text },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: colors.textSecondary },
  bodyStrong: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20, color: colors.text },
  caption: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  label: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 18, color: colors.text },
  overline: {
    fontFamily: fonts.bold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
});

/** Dinamik shrift o'lchami qo'llab-quvvatlanadi, lekin zich joylarda maket buzilmasligi uchun chegaralanadi. */
const maxScale: Record<Variant, number> = {
  display: 1.3,
  title: 1.3,
  heading: 1.4,
  subheading: 1.5,
  body: 1.6,
  bodyStrong: 1.5,
  caption: 1.4,
  label: 1.4,
  overline: 1.2,
};

/**
 * Variant qatorining tizim shrifti kattalashtirilgandagi haqiqiy balandligi (iOS Dynamic Type / Android "Shrift o'lchami").
 * Belgilangan balandlikdagi UI (tab bar, mini pleyer) shu qiymat bilan tekshiriladi (`__tests__/responsive.test.ts`).
 */
export function scaledLineHeight(variant: Variant, fontScale: number, cap = maxScale[variant]) {
  const lh = StyleSheet.flatten(variants[variant])?.lineHeight ?? 0;
  return lh * Math.min(Math.max(fontScale, 1), cap);
}

export interface AppTextProps extends TextProps {
  variant?: Variant;
  color?: string;
}

export function Text({
  variant = 'body',
  color,
  style,
  maxFontSizeMultiplier,
  ...rest
}: AppTextProps) {
  const cap = maxFontSizeMultiplier ?? maxScale[variant];
  const base = [variants[variant], color ? { color } : null, style];
  const qa = qaFontScaleStyle(base, cap);
  return <RNText {...rest} maxFontSizeMultiplier={cap} style={qa ? [base, qa] : base} />;
}
