import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { colors } from '@/theme';
import { Text } from './Text';

/** "AI" — AI artist yoki AI yaratgan qo'shiq belgisi. */
export function AiBadge({ kind = 'track' }: { kind?: 'track' | 'artist' }) {
  const { t } = useTranslation();
  return (
    <View
      style={styles.badge}
      accessible
      accessibilityRole="text"
      accessibilityLabel={t(kind === 'artist' ? 'common.aiArtist' : 'common.aiTrack')}
    >
      <Text variant="overline" color={colors.text} style={styles.text} maxFontSizeMultiplier={1}>
        AI
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderColor: 'rgba(255,255,255,0.4)',
    borderWidth: 1,
    borderRadius: 3,
    minWidth: 20,
    minHeight: 16,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { fontSize: 10, lineHeight: 12, letterSpacing: 0 },
});
