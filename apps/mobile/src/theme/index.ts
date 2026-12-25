import { colors as brandColors, radius, spacing, typography, gradients } from '@zornavo/brand';
import { Platform, type TextStyle, type ViewStyle } from 'react-native';

/**
 * Mobil mavzu: qiymatlar @zornavo/brand dan. `textMuted` brenddagi #64748b o'rniga
 * WCAG AA (4.5:1) talabiga javob beradigan och tusga ko'tarilgan (qora fonda 5.7:1).
 */
export const colors = {
  bg: brandColors.bg.primary,
  surface: brandColors.bg.secondary,
  surfaceRaised: brandColors.bg.tertiary,
  hover: brandColors.bg.hover,
  accent: brandColors.accent.DEFAULT,
  accentHover: brandColors.accent.hover,
  accentDeep: brandColors.accent.deep,
  accentGlow: brandColors.accent.glow,
  onAccent: brandColors.accent.onAccent,
  text: brandColors.text.primary,
  textSecondary: brandColors.text.secondary,
  textMuted: '#7c8aa0',
  border: brandColors.border.DEFAULT,
  borderStrong: brandColors.border.hover,
  success: brandColors.status.success,
  warning: brandColors.status.warning,
  error: brandColors.status.error,
  info: brandColors.status.info,
  overlay: 'rgba(0,0,0,0.6)',
  skeleton: '#1a1a1f',
  skeletonHighlight: '#26262d',
} as const;

export { radius, spacing, gradients };

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  black: 'Inter_900Black',
} as const;

export const fontSizes = typography.sizes;

/** Minimal bosish maydoni (Apple HIG 44pt, Material 48dp). */
export const HIT = 44;

export const layout = {
  miniPlayerHeight: 64,
  tabBarHeight: 56,
  /** Tab yorlig'i tizim shriftidan kamroq kattalashadi: 56 dp tab bar ichida ikonka bilan sig'ishi shart. */
  tabLabelMaxFontScale: 1.15,
  screenPadding: 16,
  maxContentWidth: 720,
} as const;

/**
 * Planshetda (iPad, Android sw600dp+) matn/ro'yxat ustuni markazda va `maxContentWidth` dan cho'zilmaydi; telefonda
 * (kenglik < 720) hech narsa o'zgarmaydi. ScrollView `contentContainerStyle` yoki ekran ustuniga qo'shiladi.
 */
export const contentColumn: ViewStyle = {
  width: '100%',
  maxWidth: layout.maxContentWidth,
  alignSelf: 'center',
};

/** Veb: TextInput'ning brauzer fokus halqasini o'chiradi (o'rniga o'zimizning fokus chegarasi bor). */
export const noOutline = (Platform.OS === 'web'
  ? { outlineStyle: 'none', outlineWidth: 0 }
  : {}) as unknown as TextStyle;
