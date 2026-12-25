import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { ApiError } from '@/api/errors';
import { BillingScreen } from '@/billing/ui';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { presaleApi, presaleKeys } from '@/presale/api';
import { playPurchased } from '@/presale/hooks';
import { usePresaleT } from '@/presale/i18n';
import { colors } from '@/theme';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_WAIT_MS = 90_000;

/** Mahalliy to'lovdan qaytish (`zornavo://presale/return?purchaseId=`): to'lov holati so'raladi (webhook kelguncha). */
export default function PresaleReturnScreen() {
  const { t } = usePresaleT();
  const qc = useQueryClient();
  const { purchaseId = '' } = useLocalSearchParams<{ purchaseId?: string }>();
  const valid = UUID_RE.test(purchaseId);
  const [started] = useState(() => Date.now());
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setTimedOut(true), MAX_WAIT_MS);
    return () => clearTimeout(id);
  }, []);
  const q = useQuery({
    queryKey: presaleKeys.purchase(purchaseId),
    queryFn: () => presaleApi().purchase(purchaseId),
    enabled: valid,
    retry: (n, e) => !(e instanceof ApiError && e.statusCode === 404) && n < 2,
    refetchInterval: (query) =>
      query.state.data && query.state.data.status !== 'pending'
        ? false
        : Date.now() - started > MAX_WAIT_MS
          ? false
          : 2000,
  });
  const d = q.data;
  useEffect(() => {
    if (d?.status === 'paid')
      void qc.invalidateQueries({ queryKey: presaleKeys.view(d.presaleId) });
  }, [d?.status, d?.presaleId, qc]);
  const missing = !valid || (q.error instanceof ApiError && q.error.statusCode === 404);
  const view = missing
    ? { icon: 'close-circle' as const, color: colors.error, title: t('return.missing'), text: '' }
    : d?.status === 'paid'
      ? {
          icon: 'checkmark-circle' as const,
          color: colors.success,
          title: t('return.paid', { number: d.supporterNumber ?? '' }),
          text: t('return.paidText'),
        }
      : d?.status === 'failed' || d?.status === 'canceled'
        ? {
            icon: 'close-circle' as const,
            color: colors.error,
            title: t('return.failed'),
            text: '',
          }
        : d?.status === 'refunded'
          ? {
              icon: 'refresh-circle' as const,
              color: colors.textSecondary,
              title: t('return.refunded'),
              text: '',
            }
          : timedOut
            ? {
                icon: 'time' as const,
                color: colors.accent,
                title: t('return.pending'),
                text: t('return.pendingText'),
              }
            : null;
  return (
    <BillingScreen title={t('return.title')}>
      <View style={styles.center} accessibilityLiveRegion="polite">
        {view ? (
          <Icon name={view.icon} size={72} color={view.color} />
        ) : (
          <ActivityIndicator size="large" color={colors.accent} />
        )}
        <Text variant="title" style={styles.text}>
          {view?.title ?? t('return.checking')}
        </Text>
        <Text variant="body" style={styles.text}>
          {view ? view.text : t('return.checkingHint')}
        </Text>
        <View style={styles.actions}>
          {d?.status === 'paid' ? (
            <Button
              fullWidth
              icon="play"
              title={t('listen')}
              onPress={() => void playPurchased(d.presaleId, '').catch(() => undefined)}
            />
          ) : null}
          {d ? (
            <Button
              fullWidth
              kind="secondary"
              title={t('return.back')}
              onPress={() => router.replace(`/presale/${d.presaleId}`)}
            />
          ) : null}
          <Button
            fullWidth
            kind="ghost"
            title={t('return.home')}
            onPress={() => router.replace('/')}
          />
        </View>
      </View>
    </BillingScreen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', gap: 12, paddingTop: 48 },
  text: { textAlign: 'center' },
  actions: { alignSelf: 'stretch', gap: 10, marginTop: 16 },
});
