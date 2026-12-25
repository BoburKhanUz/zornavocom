import { cardBindIdSchema } from '@zornavo/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { ApiError } from '@/api/errors';
import { billingApi } from '@/billing/api';
import { useBillingT } from '@/billing/i18n';
import { BillingScreen } from '@/billing/ui';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { colors } from '@/theme';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_WAIT_MS = 90_000;

export default function ReturnScreen() {
  const { bind } = useLocalSearchParams<{ bind?: string }>();
  return bind !== undefined ? <CardBindReturn bindId={bind} /> : <PaymentReturn />;
}

/** Octo karta sahifasidan qaytish: token callback orqali saqlanguncha holatni so'raydi. */
function CardBindReturn({ bindId }: { bindId: string }) {
  const { t } = useBillingT();
  const qc = useQueryClient();
  const valid = cardBindIdSchema.safeParse(bindId).success;
  const [started] = useState(() => Date.now());
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setTimedOut(true), MAX_WAIT_MS);
    return () => clearTimeout(id);
  }, []);
  const q = useQuery({
    queryKey: ['billing', 'card-bind', bindId],
    queryFn: () => billingApi().cardBindStatus(bindId),
    enabled: valid,
    retry: (n, e) => !(e instanceof ApiError && e.statusCode === 404) && n < 2,
    refetchInterval: (query) => {
      if (query.state.data && query.state.data.status !== 'pending') return false;
      return Date.now() - started > MAX_WAIT_MS ? false : 2000;
    },
  });
  const s = q.data?.status;
  useEffect(() => {
    if (s === 'succeeded') void qc.invalidateQueries({ queryKey: ['billing', 'me'] });
  }, [s, qc]);
  const card = q.data?.method;
  const missing = !valid || (q.error instanceof ApiError && q.error.statusCode === 404);
  const view = missing
    ? {
        icon: 'close-circle' as const,
        color: colors.error,
        title: t('return.cardMissing'),
        text: '',
      }
    : s === 'succeeded'
      ? {
          icon: 'checkmark-circle' as const,
          color: colors.success,
          title: t('return.cardSucceeded'),
          text: t('return.cardSucceededText'),
        }
      : s === 'failed'
        ? {
            icon: 'close-circle' as const,
            color: colors.error,
            title: t('return.cardFailed'),
            text: t('return.cardFailedText'),
          }
        : timedOut
          ? {
              icon: 'time' as const,
              color: colors.accent,
              title: t('return.cardPending'),
              text: t('return.cardPendingText'),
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
          {view?.title ?? t('return.cardChecking')}
        </Text>
        {card ? (
          <Text variant="bodyStrong">{`${(card.brand ?? '').toUpperCase()} •••• ${card.last4 ?? '••••'}`}</Text>
        ) : null}
        <Text variant="body" style={styles.text}>
          {view ? view.text : t('return.checkingHint')}
        </Text>
        <View style={styles.actions}>
          <Button
            fullWidth
            title={t('return.toAccount')}
            onPress={() => router.replace('/premium/subscription')}
          />
        </View>
      </View>
    </BillingScreen>
  );
}

function PaymentReturn() {
  const { t } = useBillingT();
  const { paymentId = '' } = useLocalSearchParams<{ paymentId?: string }>();
  const valid = UUID_RE.test(paymentId);
  const [started] = useState(() => Date.now());
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setTimedOut(true), MAX_WAIT_MS);
    return () => clearTimeout(id);
  }, []);
  const q = useQuery({
    queryKey: ['billing', 'payment', paymentId],
    queryFn: () => billingApi().payment(paymentId),
    enabled: valid,
    retry: (n, e) => !(e instanceof ApiError && e.statusCode === 404) && n < 2,
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      if (s && s !== 'pending' && s !== 'processing') return false;
      return Date.now() - started > MAX_WAIT_MS ? false : 2000;
    },
  });
  const s = q.data?.status;
  const missing = !valid || (q.error instanceof ApiError && q.error.statusCode === 404);
  const view = missing
    ? { icon: 'close-circle' as const, color: colors.error, title: t('return.missing'), text: '' }
    : s === 'succeeded'
      ? {
          icon: 'checkmark-circle' as const,
          color: colors.success,
          title: t('return.succeeded'),
          text: t('return.succeededText'),
        }
      : s === 'failed' || s === 'canceled'
        ? {
            icon: 'close-circle' as const,
            color: colors.error,
            title: t('return.failed'),
            text: t('return.failedText'),
          }
        : s === 'refunded' || s === 'partially_refunded'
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
          {s === 'succeeded' ? (
            <Button
              fullWidth
              title={t('return.toAccount')}
              onPress={() => router.replace('/premium/subscription')}
            />
          ) : null}
          {s === 'failed' || s === 'canceled' ? (
            <Button
              fullWidth
              title={t('return.tryAgain')}
              onPress={() => router.replace('/premium')}
            />
          ) : null}
          <Button
            fullWidth
            kind="secondary"
            title={t('return.toHome')}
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
  actions: { gap: 10, marginTop: 16, alignSelf: 'stretch' },
});
