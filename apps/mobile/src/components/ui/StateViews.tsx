import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { isApiError } from '@/api/errors';
import { apiErrorText } from '@/i18n';
import { colors } from '@/theme';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export function EmptyState({
  icon,
  title,
  hint,
  actionLabel,
  onAction,
}: {
  icon: IconName;
  title: string;
  hint?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View testID="empty-state" style={styles.wrap} accessibilityRole="summary">
      <View style={styles.iconCircle}>
        <Icon name={icon} size={30} color={colors.accent} />
      </View>
      <Text variant="subheading" style={styles.center}>
        {title}
      </Text>
      {hint ? (
        <Text variant="body" style={styles.center}>
          {hint}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button title={actionLabel} onPress={onAction} style={styles.action} />
      ) : null}
    </View>
  );
}

/** Xato holati: tarmoq yoki server xatosiga mos matn va "Qayta urinish". */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  const network = isApiError(error) && error.code === 'NETWORK_ERROR';
  const notFound = isApiError(error) && error.statusCode === 404;
  // Server band (503 OVERLOADED, qayta urinishlardan keyin ham) — maxsus matn (apiErrors.OVERLOADED).
  const overloaded =
    isApiError(error) && error.code === 'OVERLOADED' ? apiErrorText('OVERLOADED') : null;
  return (
    <EmptyState
      icon={
        network ? 'cloud-offline-outline' : notFound ? 'search-outline' : 'alert-circle-outline'
      }
      title={network ? t('errors.network') : notFound ? t('errors.notFound') : t('errors.generic')}
      hint={
        network
          ? t('errors.networkHint')
          : notFound
            ? t('errors.notFoundHint')
            : (overloaded ?? t('errors.genericHint'))
      }
      actionLabel={onRetry && !notFound ? t('common.retry') : undefined}
      onAction={onRetry}
    />
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingVertical: 48,
    gap: 10,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(250,204,21,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  center: { textAlign: 'center' },
  action: { alignSelf: 'center', marginTop: 10 },
});
