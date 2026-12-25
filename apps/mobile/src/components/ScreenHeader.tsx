import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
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
  return (
    <View style={[styles.row, contentColumn, maxWidth ? { maxWidth } : null]}>
      <Text variant="title" accessibilityRole="header" style={styles.title} numberOfLines={2}>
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
  title: { flex: 1 },
});
