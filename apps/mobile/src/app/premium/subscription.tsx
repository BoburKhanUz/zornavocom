import { CHECKOUT_PROVIDERS, type CheckoutProvider, type SubscriptionView } from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Platform, Share, StyleSheet, View } from 'react-native';
import { billingApi, isSafeRedirect } from '@/billing/api';
import { formatDate, formatMoney } from '@/billing/format';
import { useBillingT } from '@/billing/i18n';
import { BillingScreen, Panel, Pill, useBillingError } from '@/billing/ui';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';

function confirm(message: string, onYes: () => void, yes: string, no: string) {
  if (Platform.OS === 'web') return onYes();
  Alert.alert('', message, [
    { text: no, style: 'cancel' },
    { text: yes, style: 'destructive', onPress: onYes },
  ]);
}

export default function SubscriptionScreen() {
  const { t, locale } = useBillingT();
  const errorText = useBillingError();
  const qc = useQueryClient();
  const status = useAuth((s) => s.status);
  const me = useQuery({ queryKey: ['billing', 'me'], queryFn: () => billingApi().me(), enabled: status === 'authed' });
  const payments = useQuery({ queryKey: ['billing', 'payments'], queryFn: () => billingApi().payments(), enabled: status === 'authed' });
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const done = { onSuccess: () => void qc.invalidateQueries({ queryKey: ['billing'] }), onError: (e: unknown) => toast({ message: errorText(e), tone: 'error' }) };
  const cancel = useMutation({ mutationFn: () => billingApi().cancel(), ...done });
  const resume = useMutation({ mutationFn: () => billingApi().resume(), ...done });
  const leave = useMutation({ mutationFn: () => billingApi().leave(), ...done });
  const remove = useMutation({ mutationFn: (id: string) => billingApi().removeMember(id), ...done });
  const undoChange = useMutation({ mutationFn: () => billingApi().cancelPendingChange(), ...done });
  const [provider, setProvider] = useState<CheckoutProvider>('payme');
  const renew = useMutation({
    mutationFn: () => billingApi().renew(provider),
    onSuccess: async (r) => {
      done.onSuccess();
      if (r.kind === 'redirect') {
        if (isSafeRedirect(r.redirectUrl)) await Linking.openURL(r.redirectUrl);
        else toast({ message: errorText(null), tone: 'error' });
      }
    },
    onError: done.onError,
  });
  const card = useMutation({
    mutationFn: async ({ id, kind }: { id: string; kind: 'default' | 'remove' }) => {
      if (kind === 'default') await billingApi().setDefaultCard(id);
      else await billingApi().removeCard(id);
    },
    ...done,
  });
  const invite = useMutation({ mutationFn: () => billingApi().invite(), onSuccess: (r) => { setInviteUrl(r.inviteUrl); done.onSuccess(); }, onError: done.onError });

  if (status !== 'authed') {
    return (
      <BillingScreen title={t('account.title')}>
        <Text variant="body">{t('common.loginRequired')}</Text>
        <Button title={t('common.login')} onPress={() => router.push('/login')} />
      </BillingScreen>
    );
  }
  if (me.isError) return <BillingScreen title={t('account.title')}><ErrorState error={me.error} onRetry={() => void me.refetch()} /></BillingScreen>;
  const sub: SubscriptionView | null | undefined = me.data?.subscription;
  const owner = sub?.role === 'owner';
  const end = sub?.status === 'trialing' ? sub.trialEndsAt : sub?.currentPeriodEnd;
  const members = sub?.members.filter((m) => m.status === 'active' || m.status === 'invited') ?? [];

  return (
    <BillingScreen title={t('account.title')}>
      {me.data?.allFreeMode ? <Text variant="bodyStrong" color={colors.accent}>{t('account.freeModeNote')}</Text> : null}
      {me.isPending ? <Text variant="body">{t('common.loading')}</Text> : !sub ? (
        <Panel>
          <Text variant="subheading">{t('account.noSubscription')}</Text>
          <Text variant="body">{t('account.noSubscriptionText')}</Text>
          <Button title={t('account.getPremium')} onPress={() => router.push('/premium')} />
        </Panel>
      ) : (
        <>
          <Panel>
            <Text variant="heading">Premium {t(`plans.${sub.plan.code}`)}</Text>
            <Pill label={t(`status.${sub.status}`)} tone={sub.status === 'active' ? 'green' : sub.status === 'trialing' ? 'gold' : sub.status === 'past_due' ? 'red' : 'muted'} />
            {owner && sub.price ? (
              <Text variant="body">
                {t('common.sum', { amount: formatMoney(sub.price.amountMinor, locale) })}
                {sub.price.period === 'year' ? t('common.perYear') : t('common.perMonth')}
              </Text>
            ) : null}
            {!owner ? <Text variant="body">{t('account.memberOf', { plan: t(`plans.${sub.plan.code}`) })}</Text> : null}
            {owner ? (
              <Text variant="bodyStrong">
                {sub.status === 'past_due' && sub.graceUntil
                  ? t('account.graceUntil', { date: formatDate(sub.graceUntil) })
                  : sub.status === 'trialing'
                    ? t('account.trialEnds', { date: formatDate(end) })
                    : sub.cancelAtPeriodEnd || !sub.autoRenew
                      ? t('account.endsOn', { date: formatDate(end) })
                      : t('account.renewsOn', { date: formatDate(end) })}
              </Text>
            ) : null}
            {owner ? <Text variant="caption">{sub.autoRenew ? t('account.autoRenewOn') : t('account.autoRenewOff')}</Text> : null}
            {sub.pendingChange ? (
              <View style={styles.pending}>
                <Text variant="caption" color={colors.accent} style={styles.flex}>
                  {t('account.pendingChange', { date: formatDate(sub.pendingChange.effectiveAt), plan: t(`plans.${sub.pendingChange.planCode}`) })}
                </Text>
                <Button size="sm" kind="ghost" title={t('account.undoChange')} onPress={() => undoChange.mutate()} loading={undoChange.isPending} />
              </View>
            ) : null}
            {owner ? (
              sub.cancelAtPeriodEnd ? (
                <Button title={t('account.resume')} onPress={() => resume.mutate()} loading={resume.isPending} />
              ) : sub.status !== 'past_due' ? (
                <Button kind="secondary" title={t('account.cancel')} onPress={() => confirm(t('account.cancelConfirm'), () => cancel.mutate(), t('account.cancel'), t('common.close'))} loading={cancel.isPending} />
              ) : null
            ) : (
              <Button kind="danger" title={t('account.leave')} onPress={() => confirm(t('account.leaveConfirm'), () => leave.mutate(), t('account.leave'), t('common.close'))} loading={leave.isPending} />
            )}
          </Panel>

          {owner && !me.data?.allFreeMode && (sub.status === 'past_due' || !sub.autoRenew) && !sub.cancelAtPeriodEnd ? (
            <Panel>
              <Text variant="label">{t('paywall.payWith')}</Text>
              <View style={styles.providers} accessibilityRole="radiogroup" accessibilityLabel={t('paywall.payWith')}>
                {CHECKOUT_PROVIDERS.map((p) => (
                  <PressableScale key={p} accessibilityRole="radio" accessibilityState={{ checked: provider === p }} onPress={() => setProvider(p)} style={[styles.provider, provider === p && styles.providerActive]}>
                    <Text variant="label" numberOfLines={1}>{t(`providers.${p}`)}</Text>
                  </PressableScale>
                ))}
              </View>
              <Button title={t('account.renewNow')} onPress={() => renew.mutate()} loading={renew.isPending} />
            </Panel>
          ) : null}

          {owner && sub.plan.maxMembers > 1 ? (
            <Panel>
              <Text variant="subheading">{t('account.membersTitle', { count: members.length, max: sub.plan.maxMembers })}</Text>
              {members.map((m) => (
                <View key={m.id} style={styles.row}>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong">{m.displayName ?? m.invitePhoneMasked ?? '—'}</Text>
                    <Text variant="caption">{m.role === 'owner' ? t('account.owner') : m.status === 'invited' ? t('account.invited') : formatDate(m.joinedAt)}</Text>
                  </View>
                  {m.role !== 'owner' ? (
                    <Button size="sm" kind="ghost" title={t('account.remove')} onPress={() => confirm(t('account.removeConfirm'), () => remove.mutate(m.id), t('account.remove'), t('common.close'))} />
                  ) : null}
                </View>
              ))}
              {members.length < sub.plan.maxMembers ? <Button kind="secondary" icon="person-add-outline" title={t('account.invite')} onPress={() => invite.mutate()} loading={invite.isPending} /> : null}
              {inviteUrl ? (
                <View style={styles.invite}>
                  <Text variant="caption" selectable>{inviteUrl}</Text>
                  <Button size="sm" icon="share-outline" title={t('mobile.share')} onPress={() => void Share.share({ message: inviteUrl })} />
                </View>
              ) : null}
            </Panel>
          ) : null}
        </>
      )}

      {me.data && me.data.paymentMethods.length > 0 ? (
        <Panel>
          <Text variant="subheading">{t('account.paymentMethods')}</Text>
          {me.data.paymentMethods.map((c) => (
            <View key={c.id} style={styles.cardRow}>
              <Icon name="card-outline" size={22} color={colors.textSecondary} />
              <View style={styles.cardBody}>
                <Text variant="bodyStrong">{`${(c.brand ?? t(`providers.${c.provider === 'click' ? 'click' : 'payme'}`)).toUpperCase()} •••• ${c.last4 ?? '••••'}`}</Text>
                <Text variant="caption">
                  {t(`providers.${c.provider === 'click' ? 'click' : 'payme'}`)}
                  {c.expMonth && c.expYear ? ` · ${String(c.expMonth).padStart(2, '0')}/${String(c.expYear).slice(-2)}` : ''}
                </Text>
                <View style={styles.cardActions}>
                  {c.isDefault ? <Pill label={t('account.cardDefault')} tone="gold" /> : <Button size="sm" kind="ghost" title={t('account.makeDefault')} onPress={() => card.mutate({ id: c.id, kind: 'default' })} />}
                  <Button size="sm" kind="ghost" title={t('account.removeCard')} onPress={() => confirm(t('account.removeCard'), () => card.mutate({ id: c.id, kind: 'remove' }), t('account.removeCard'), t('common.close'))} />
                </View>
              </View>
            </View>
          ))}
        </Panel>
      ) : null}

      <Panel>
        <Text variant="subheading">{t('account.history')}</Text>
        {(payments.data?.items ?? []).length === 0 ? <Text variant="body">{t('account.noPayments')}</Text> : null}
        {(payments.data?.items ?? []).map((p) => (
          <View key={p.id} style={styles.row}>
            <View style={styles.flex}>
              <Text variant="bodyStrong">{t('common.sum', { amount: formatMoney(p.amountMinor, locale) })}</Text>
              <Text variant="caption">{formatDate(p.paidAt ?? p.createdAt)}</Text>
            </View>
            <Pill label={t(`account.paymentStatus.${p.status}`)} tone={p.status === 'succeeded' ? 'green' : p.status === 'failed' || p.status === 'canceled' ? 'red' : 'muted'} />
          </View>
        ))}
      </Panel>
    </BillingScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  flex: { flex: 1 },
  invite: { gap: 8, padding: 12, borderRadius: 12, backgroundColor: colors.surfaceRaised },
  pending: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 6 },
  cardBody: { flex: 1, gap: 2 },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 6 },
  providers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  provider: { paddingHorizontal: 14, minHeight: 40, borderRadius: 20, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  providerActive: { borderColor: colors.accent, backgroundColor: colors.surfaceRaised },
});
