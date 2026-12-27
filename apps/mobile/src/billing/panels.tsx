import type {
  BillingMe,
  CheckoutProvider,
  PaymentMethodView,
  SubscriptionView,
} from '@zornavo/shared';
import { CHECKOUT_PROVIDERS } from '@zornavo/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Platform, StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { env } from '@/lib/env';
import { useFontScale } from '@/lib/qaFontScale';
import { textBasis } from '@/lib/responsive';
import { toast } from '@/stores/toast';
import { colors, radius } from '@/theme';
import { billingApi, isSafeRedirect } from './api';
import { formatDate, formatMoney } from './format';
import { useBillingT } from './i18n';
import { Panel, Pill, useBillingError } from './ui';

export function confirmAction(message: string, onYes: () => void, yes: string, no: string) {
  if (Platform.OS === 'web') return onYes();
  Alert.alert('', message, [
    { text: no, style: 'cancel' },
    { text: yes, style: 'destructive', onPress: onYes },
  ]);
}

/** Tashqi sahifadan (to'lov/karta) qaytganda qaytish ekraniga o'tish — deep link kelmasa ham ishlaydi. */
function useReturnOnForeground() {
  const pending = useRef<Record<string, string> | null>(null);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && pending.current) {
        const params = pending.current;
        pending.current = null;
        router.push({ pathname: '/premium/return', params });
      }
    });
    return () => sub.remove();
  }, []);
  return async (url: string, params: Record<string, string>) => {
    pending.current = params;
    await Linking.openURL(url);
  };
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ['billing'] });
}

function ProviderPicker({
  value,
  onChange,
  providers,
  label,
}: {
  value: CheckoutProvider | null;
  onChange(p: CheckoutProvider): void;
  providers: readonly CheckoutProvider[];
  label: string;
}) {
  const { t } = useBillingT();
  return (
    <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {providers.map((p) => (
        <PressableScale
          key={p}
          accessibilityRole="radio"
          accessibilityState={{ checked: value === p }}
          onPress={() => onChange(p)}
          style={[styles.chip, value === p && styles.chipActive]}
        >
          <Text variant="label" numberOfLines={1}>
            {t(`providers.${p}`)}
          </Text>
        </PressableScale>
      ))}
    </View>
  );
}

/** Tarifni o'zgartirish: upgrade — darhol (to'lov sahifasi), downgrade — davr oxirida. Kutilayotgan o'zgarishni bekor qilish. */
export function PlanChangePanel({ sub }: { sub: SubscriptionView }) {
  const basis = textBasis(120, useFontScale());
  const { t, locale } = useBillingT();
  const errorText = useBillingError();
  const invalidate = useInvalidate();
  const openExternal = useReturnOnForeground();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [provider, setProvider] = useState<CheckoutProvider | null>(null);
  const plans = useQuery({
    queryKey: ['billing', 'plans'],
    queryFn: () => billingApi().plans(),
    enabled: open,
  });
  const providers = plans.data?.providers ?? [];
  const effective =
    provider ??
    (providers.includes(sub.provider as CheckoutProvider)
      ? (sub.provider as CheckoutProvider)
      : providers[0]) ??
    null;
  const undo = useMutation({
    mutationFn: () => billingApi().cancelPendingChange(),
    onSuccess: invalidate,
    onError: (e) => toast({ message: errorText(e), tone: 'error' }),
  });
  const change = useMutation({
    mutationFn: () => billingApi().change(selected!, effective!),
    onSuccess: async (r) => {
      if (r.kind === 'redirect') {
        if (isSafeRedirect(r.redirectUrl))
          await openExternal(r.redirectUrl, { paymentId: r.paymentId });
        return;
      }
      toast({
        message:
          r.kind === 'scheduled'
            ? t('account.changeScheduled', { date: formatDate(r.effectiveAt) })
            : t('account.changeApplied'),
      });
      setOpen(false);
      setSelected(null);
      invalidate();
    },
    onError: (e) => toast({ message: errorText(e), tone: 'error' }),
  });

  return (
    <Panel>
      {sub.pendingChange ? (
        <View style={[styles.row, styles.wrap]}>
          <Text variant="body" color={colors.accent} style={styles.wrapText}>
            {t('account.pendingChange', {
              date: formatDate(sub.pendingChange.effectiveAt),
              plan: t(`plans.${sub.pendingChange.planCode}`),
            })}
          </Text>
          <Button
            size="sm"
            kind="ghost"
            title={t('account.undoChange')}
            onPress={() => undo.mutate()}
            loading={undo.isPending}
          />
        </View>
      ) : null}
      {!open ? (
        <Button
          kind="secondary"
          icon="swap-horizontal-outline"
          title={t('account.changePlan')}
          onPress={() => setOpen(true)}
          testID="change-plan"
        />
      ) : (
        <>
          <Text variant="subheading">{t('account.changePlanTitle')}</Text>
          <Text variant="caption">{t('account.changePlanText')}</Text>
          {plans.isPending ? <Text variant="body">{t('common.loading')}</Text> : null}
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t('account.changePlanTitle')}
            style={styles.options}
          >
            {(plans.data?.plans ?? []).flatMap((plan) =>
              plan.prices.map((price) => {
                const current = price.id === sub.price?.id;
                const active = selected === price.id;
                return (
                  <PressableScale
                    key={price.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active, disabled: current }}
                    disabled={current}
                    onPress={() => setSelected(price.id)}
                    style={[styles.option, active && styles.chipActive, current && styles.disabled]}
                  >
                    <View style={[styles.wrapText, { minWidth: basis }]}>
                      <Text variant="bodyStrong">
                        {t(`plans.${plan.code}`)} ·{' '}
                        {price.period === 'year' ? t('paywall.yearly') : t('paywall.monthly')}
                      </Text>
                      <Text variant="caption">
                        {t('paywall.members', { count: plan.maxMembers })}
                        {current ? ` · ${t('account.currentPlan')}` : ''}
                      </Text>
                    </View>
                    <Text variant="label">
                      {t('common.sum', { amount: formatMoney(price.amountMinor, locale) })}
                      {price.period === 'year' ? t('common.perYear') : t('common.perMonth')}
                    </Text>
                  </PressableScale>
                );
              }),
            )}
          </View>
          {providers.length ? (
            <ProviderPicker
              value={effective}
              onChange={setProvider}
              providers={providers}
              label={t('paywall.payWith')}
            />
          ) : null}
          <Button
            testID="change-plan-submit"
            title={t('account.changePlanSubmit')}
            onPress={() => change.mutate()}
            loading={change.isPending}
            disabled={!selected || !effective}
          />
          <Button kind="ghost" title={t('common.close')} onPress={() => setOpen(false)} />
        </>
      )}
    </Panel>
  );
}

/** Qo'lda uzaytirish (avtomatik o'chiq yoki to'lov kechikkan). */
export function RenewPanel() {
  const { t } = useBillingT();
  const errorText = useBillingError();
  const openExternal = useReturnOnForeground();
  const plans = useQuery({ queryKey: ['billing', 'plans'], queryFn: () => billingApi().plans() });
  const providers = plans.data?.providers ?? [];
  const [provider, setProvider] = useState<CheckoutProvider | null>(null);
  const effective = provider ?? providers[0] ?? null;
  const renew = useMutation({
    mutationFn: () => billingApi().renew(effective!),
    onSuccess: async (r) => {
      if (r.kind === 'redirect' && isSafeRedirect(r.redirectUrl))
        await openExternal(r.redirectUrl, { paymentId: r.paymentId });
    },
    onError: (e) => toast({ message: errorText(e), tone: 'error' }),
  });
  return (
    <Panel>
      <Text variant="label">{t('account.renewWith')}</Text>
      <ProviderPicker
        value={effective}
        onChange={setProvider}
        providers={providers}
        label={t('account.renewWith')}
      />
      <Button
        title={t('account.renewNow')}
        onPress={() => renew.mutate()}
        loading={renew.isPending}
        disabled={!effective}
      />
    </Panel>
  );
}

const providerLabel = (t: (k: string) => string, c: PaymentMethodView) =>
  (CHECKOUT_PROVIDERS as readonly string[]).includes(c.provider)
    ? t(`providers.${c.provider}`)
    : c.provider;

/** Saqlangan kartalar: asosiy qilish, o'chirish, yangi karta (Octo hosted sahifasi, PAN ilovaga kirmaydi). */
export function PaymentMethodsPanel({ me }: { me: BillingMe }) {
  const basis = textBasis(130, useFontScale());
  const { t } = useBillingT();
  const errorText = useBillingError();
  const invalidate = useInvalidate();
  const openExternal = useReturnOnForeground();
  const onError = (e: unknown) => toast({ message: errorText(e), tone: 'error' });
  const makeDefault = useMutation({
    mutationFn: (id: string) => billingApi().setDefaultCard(id),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => billingApi().removeCard(id),
    onSuccess: invalidate,
    onError,
  });
  const add = useMutation({
    mutationFn: () => billingApi().startCardBind(me.paymentMethods.length === 0),
    onSuccess: async (r) => {
      if (env.useMocks)
        return router.push({ pathname: '/premium/return', params: { bind: r.bindId } });
      if (isSafeRedirect(r.redirectUrl)) await openExternal(r.redirectUrl, { bind: r.bindId });
    },
    onError,
  });
  return (
    <Panel>
      <Text variant="subheading">{t('account.paymentMethods')}</Text>
      {me.paymentMethods.length === 0 ? <Text variant="body">{t('account.noCards')}</Text> : null}
      {me.paymentMethods.map((c) => (
        <View key={c.id} style={styles.card}>
          <View style={[styles.row, styles.wrap]}>
            <Icon name="card-outline" size={24} color={colors.textSecondary} />
            <View style={[styles.wrapText, { minWidth: basis }]}>
              <Text variant="bodyStrong">
                {(c.brand ?? providerLabel(t, c)).toUpperCase()} •••• {c.last4 ?? '••••'}
              </Text>
              <Text variant="caption">
                {providerLabel(t, c)}
                {c.expMonth && c.expYear
                  ? ` · ${String(c.expMonth).padStart(2, '0')}/${String(c.expYear).slice(-2)}`
                  : ''}
              </Text>
            </View>
            {c.isDefault ? <Pill label={t('account.cardDefault')} tone="gold" /> : null}
          </View>
          <View style={styles.cardActions}>
            {c.isDefault ? null : (
              <Button
                size="sm"
                kind="ghost"
                title={t('account.makeDefault')}
                onPress={() => makeDefault.mutate(c.id)}
              />
            )}
            <Button
              size="sm"
              kind="ghost"
              title={t('account.removeCard')}
              onPress={() =>
                confirmAction(
                  t('account.removeCardConfirm'),
                  () => remove.mutate(c.id),
                  t('account.removeCard'),
                  t('common.close'),
                )
              }
            />
          </View>
        </View>
      ))}
      <Button
        kind="secondary"
        icon="add"
        title={t('account.addCard')}
        onPress={() => add.mutate()}
        loading={add.isPending}
        testID="add-card"
      />
      <Text variant="caption" style={styles.muted}>
        {t('account.addCardNote')}
      </Text>
    </Panel>
  );
}

/** To'lovlar tarixi: sahifalash va fiskal chek havolasi (faqat https). */
export function PaymentHistoryPanel({ enabled }: { enabled: boolean }) {
  const historyBasis = textBasis(100, useFontScale());
  const { t, locale } = useBillingT();
  const q = useInfiniteQuery({
    queryKey: ['billing', 'payments'],
    queryFn: ({ pageParam }) => billingApi().payments(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Panel>
      <Text variant="subheading">{t('account.history')}</Text>
      {items.length === 0 && !q.isPending ? (
        <Text variant="body">{t('account.noPayments')}</Text>
      ) : null}
      {items.map((p) => (
        <View key={p.id} style={[styles.row, styles.wrap]}>
          <View style={[styles.wrapText, { minWidth: historyBasis }]}>
            <Text variant="bodyStrong">
              {t('common.sum', { amount: formatMoney(p.amountMinor, locale) })}
            </Text>
            <Text variant="caption">
              {formatDate(p.paidAt ?? p.createdAt)}
              {(CHECKOUT_PROVIDERS as readonly string[]).includes(p.provider)
                ? ` · ${t(`providers.${p.provider}`)}`
                : ''}
            </Text>
          </View>
          <Pill
            label={t(`account.paymentStatus.${p.status}`)}
            tone={
              p.status === 'succeeded'
                ? 'green'
                : p.status === 'failed' || p.status === 'canceled'
                  ? 'red'
                  : 'muted'
            }
          />
          {p.receiptUrl && /^https:\/\//.test(p.receiptUrl) ? (
            <PressableScale
              accessibilityRole="link"
              accessibilityLabel={t('account.receiptOpen')}
              onPress={() => void Linking.openURL(p.receiptUrl!)}
              style={styles.receipt}
            >
              <Icon name="receipt-outline" size={20} color={colors.textSecondary} />
            </PressableScale>
          ) : null}
        </View>
      ))}
      {q.hasNextPage ? (
        <Button
          size="sm"
          kind="ghost"
          title={t('account.loadMore')}
          onPress={() => void q.fetchNextPage()}
          loading={q.isFetchingNextPage}
        />
      ) : null}
    </Panel>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  flex: { flex: 1 },
  // Tor ekran yoki katta shrift: matnga joy yetmasa tugma keyingi qatorga o'tadi (matn harfma-harf bo'linmaydi).
  wrap: { flexWrap: 'wrap' },
  wrapText: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 160 },
  card: { gap: 4 },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 4 },
  muted: { color: colors.textMuted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 44,
    flexGrow: 1,
    flexBasis: '45%',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  chipActive: { borderColor: colors.accent, backgroundColor: '#facc1514' },
  options: { gap: 8 },
  option: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    minHeight: 56,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  disabled: { opacity: 0.5 },
  receipt: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
