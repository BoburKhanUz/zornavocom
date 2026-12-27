import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { contentColumn } from '@/theme';
import { Text } from './ui/Text';

/** Sarlavha uzun tarjimalarda (ru, uz-Cyrl) kesilmasligi uchun 2 qatorgacha o'raladi. */
export function ScreenHeader({
  title,
  right,
  maxWidth,
}: {
  title: string;
  right?: ReactNode;
  /** Planshetda ustun kengligi (standart `layout.maxContentWidth`) — sarlavha kontent bilan bir chiziqda. */
  maxWidth?: number;
}) {
  const { width } = useWindowDimensions();
  const compact = Boolean(right) && width < 360;
  // "Bildirishnomalar" / "Билдиришномалар" kabi bitta uzun so'z o'rtasidan bo'linmasin.
  const longWord = compact && title.split(/\s+/).some((w) => w.length > 13);
  return (
    <View style={[styles.row, contentColumn, maxWidth ? { maxWidth } : null]}>
      {/* 320 dp: bitta uzun so'z ("Bildirishnomalar") amal tugmalarini ekrandan chiqarmasin. */}
      <Text
        variant={longWord ? 'subheading' : compact ? 'heading' : 'title'}
        maxFontSizeMultiplier={longWord ? 1 : right ? 1.1 : undefined}
        accessibilityRole="header"
        style={styles.title}
        numberOfLines={2}
      >
        {title}
      </Text>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
    minHeight: 56,
  },
  title: { flex: 1, minWidth: 0 },
});
