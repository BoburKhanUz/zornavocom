import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { useToast } from '@/stores/toast';
import { colors, radius } from '@/theme';
import { Icon } from './Icon';
import { PressableScale } from './PressableScale';
import { Text } from './Text';

/** Pastki toast: mini pleyer ustida, "Bekor qilish" tugmasi bilan. */
export function ToastHost() {
  const { t } = useTranslation();
  const current = useToast((s) => s.current);
  const dismiss = useToast((s) => s.dismiss);
  const bottom = useChromeInset();

  useEffect(() => {
    if (!current) return;
    const h = setTimeout(
      () => dismiss(current.id),
      current.durationMs ?? (current.onAction ? 5000 : 3000),
    );
    return () => clearTimeout(h);
  }, [current, dismiss]);

  if (!current) return null;
  return (
    <View pointerEvents="box-none" style={[styles.host, { bottom: bottom + 8 }]}>
      <Animated.View
        key={current.id}
        entering={FadeInDown.duration(220)}
        exiting={FadeOutDown.duration(160)}
        style={styles.toast}
        accessibilityLiveRegion="polite"
        accessibilityRole="alert"
      >
        {current.tone === 'error' ? (
          <Icon name="alert-circle" size={20} color={colors.error} />
        ) : null}
        {current.tone === 'success' ? (
          <Icon name="checkmark-circle" size={20} color={colors.accent} />
        ) : null}
        <Text variant="label" style={styles.msg} numberOfLines={2}>
          {current.message}
        </Text>
        {current.onAction ? (
          <PressableScale
            onPress={() => {
              current.onAction?.();
              dismiss(current.id);
            }}
            accessibilityLabel={current.actionLabel ?? t('common.undo')}
            style={styles.action}
          >
            <Text variant="label" color={colors.accent}>
              {current.actionLabel ?? t('common.undo')}
            </Text>
          </PressableScale>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 12, right: 12, alignItems: 'center' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#2a2a31',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingLeft: 16,
    paddingRight: 8,
    minHeight: 52,
    width: '100%',
    maxWidth: 560,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  msg: { flex: 1, color: colors.text, paddingVertical: 10 },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
});
