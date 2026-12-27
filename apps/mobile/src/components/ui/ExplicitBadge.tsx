import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { colors } from '@/theme';
import { Text } from './Text';

/** "E" — 18+ belgisi. */
export function ExplicitBadge() {
  const { t } = useTranslation();
  return (
    <View
      style={styles.badge}
      accessible
      accessibilityRole="text"
      accessibilityLabel={t('a11y.explicitBadge')}
    >
      <Text variant="overline" color={colors.bg} style={styles.text} maxFontSizeMultiplier={1}>
        E
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    backgroundColor: '#a1a1aa',
    borderRadius: 3,
    width: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { fontSize: 10, lineHeight: 12, letterSpacing: 0 },
});
