import { StyleSheet, View } from 'react-native';
import { colors } from '@/theme';
import { PressableScale } from './PressableScale';
import { Text } from './Text';

export function SectionHeader({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.row}>
      <Text variant="heading" accessibilityRole="header" style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      {actionLabel && onAction ? (
        <PressableScale
          onPress={onAction}
          accessibilityLabel={`${title}: ${actionLabel}`}
          hitSlop={12}
          style={styles.action}
        >
          <Text variant="caption" color={colors.textSecondary}>
            {actionLabel}
          </Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginTop: 28,
    marginBottom: 12,
  },
  title: { flex: 1 },
  action: { minHeight: 32, justifyContent: 'center', paddingLeft: 12 },
});
