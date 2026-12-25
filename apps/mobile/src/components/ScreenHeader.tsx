import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './ui/Text';

/** Sarlavha uzun tarjimalarda (ru, uz-Cyrl) kesilmasligi uchun 2 qatorgacha o'raladi. */
export function ScreenHeader({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={styles.row}>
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
