import type { SubscriptionView } from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { billingApi } from '@/billing/api';
import { formatDate, formatMoney } from '@/billing/format';
import { useBillingT } from '@/billing/i18n';
import {
  confirmAction as confirm,
  PaymentHistoryPanel,
  PaymentMethodsPanel,
  PlanChangePanel,
  RenewPanel,
} from '@/billing/panels';
import { BillingScreen, Panel, Pill, useBillingError } from '@/billing/ui';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';

export default function SubscriptionScreen() {
  const { t, locale } = useBillingT();
  const errorText = useBillingError();
  const qc = useQueryClient();
  const status = useAuth((s) => s.status);
  const me = useQuery({
    queryKey: ['billing', 'me'],
    queryFn: () => billingApi().me(),
    enabled: status === 'authed',
  });
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const done = {
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['billing'] }),
    onError: (e: unknown) => toast({ message: errorText(e), tone: 'error' }),
  };
  const cancel = useMutation({ mutationFn: () => billingApi().cancel(), ...done });
  const resume = useMutation({ mutationFn: () => billingApi().resume(), ...done });
  const leave = useMutation({ mutationFn: () => billingApi().leave(), ...done });
  const remove = useMutation({
    mutationFn: (id: string) => billingApi().removeMember(id),
    ...done,
  });
  const invite = useMutation({
    mutationFn: () => billingApi().invite(),
    onSuccess: (r) => {
      setInviteUrl(r.inviteUrl);
      done.onSuccess();
    },
    onError: done.onError,
  });

  if (status !== 'authed') {
    return (
      <BillingScreen title={t('account.title')}>
        <Text variant="body">{t('common.loginRequired')}</Text>
        <Button title={t('common.login')} onPress={() => router.push('/login')} />
      </BillingScreen>
    );
  }
  if (me.isError)
    return (
      <BillingScreen title={t('account.title')}>
        <ErrorState error={me.error} onRetry={() => void me.refetch()} />
      </BillingScreen>
    );
  const sub: SubscriptionView | null | undefined = me.data?.subscription;
  const owner = sub?.role === 'owner';
  const end = sub?.status === 'trialing' ? sub.trialEndsAt : sub?.currentPeriodEnd;
  const members = sub?.members.filter((m) => m.status === 'active' || m.status === 'invited') ?? [];

  return (
    <BillingScreen title={t('account.title')}>
      {me.data?.allFreeMode ? (
        <Text variant="bodyStrong" color={colors.accent}>
          {t('account.freeModeNote')}
        </Text>
      ) : null}
      {me.isPending ? (
        <Text variant="body">{t('common.loading')}</Text>
      ) : !sub ? (
        <Panel>
          <Text variant="subheading">{t('account.noSubscription')}</Text>
          <Text variant="body">{t('account.noSubscriptionText')}</Text>
          <Button title={t('account.getPremium')} onPress={() => router.push('/premium')} />
        </Panel>
      ) : (
        <>
          <Panel>
            <Text variant="heading">Premium {t(`plans.${sub.plan.code}`)}</Text>
            <Pill
              label={t(`status.${sub.status}`)}
              tone={
                sub.status === 'active'
                  ? 'green'
                  : sub.status === 'trialing'
                    ? 'gold'
                    : sub.status === 'past_due'
                      ? 'red'
                      : 'muted'
              }
            />
            {owner && sub.price ? (
              <Text variant="body">
                {t('common.sum', { amount: formatMoney(sub.price.amountMinor, locale) })}
                {sub.price.period === 'year' ? t('common.perYear') : t('common.perMonth')}
              </Text>
            ) : null}
            {!owner ? (
              <Text variant="body">
                {t('account.memberOf', { plan: t(`plans.${sub.plan.code}`) })}
              </Text>
            ) : null}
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
            {owner ? (
              <Text variant="caption">
                {sub.autoRenew ? t('account.autoRenewOn') : t('account.autoRenewOff')}
              </Text>
            ) : null}
            {owner ? (
              sub.cancelAtPeriodEnd ? (
                <Button
                  title={t('account.resume')}
                  onPress={() => resume.mutate()}
                  loading={resume.isPending}
                />
              ) : sub.status !== 'past_due' ? (
                <Button
                  kind="secondary"
                  title={t('account.cancel')}
                  onPress={() =>
                    confirm(
                      t('account.cancelConfirm'),
                      () => cancel.mutate(),
                      t('account.cancel'),
                      t('common.close'),
                    )
                  }
                  loading={cancel.isPending}
                />
              ) : null
            ) : (
              <Button
                kind="danger"
                title={t('account.leave')}
                onPress={() =>
                  confirm(
                    t('account.leaveConfirm'),
                    () => leave.mutate(),
                    t('account.leave'),
                    t('common.close'),
                  )
                }
                loading={leave.isPending}
              />
            )}
          </Panel>

          {owner &&
          !me.data?.allFreeMode &&
          (sub.status === 'active' || sub.status === 'trialing') ? (
            <PlanChangePanel sub={sub} />
          ) : null}
          {owner &&
          !me.data?.allFreeMode &&
          (sub.status === 'past_due' || !sub.autoRenew) &&
          !sub.cancelAtPeriodEnd ? (
            <RenewPanel />
          ) : null}

          {owner && sub.plan.maxMembers > 1 ? (
            <Panel>
              <Text variant="subheading">
                {t('account.membersTitle', { count: members.length, max: sub.plan.maxMembers })}
              </Text>
              {members.map((m) => (
                <View key={m.id} style={styles.row}>
                  <View style={styles.memberName}>
                    <Text variant="bodyStrong">{m.displayName ?? m.invitePhoneMasked ?? '—'}</Text>
                    <Text variant="caption">
                      {m.role === 'owner'
                        ? t('account.owner')
                        : m.status === 'invited'
                          ? t('account.invited')
                          : formatDate(m.joinedAt)}
                    </Text>
                  </View>
                  {m.role !== 'owner' ? (
                    <Button
                      size="sm"
                      kind="ghost"
                      title={t('account.remove')}
                      onPress={() =>
                        confirm(
                          t('account.removeConfirm'),
                          () => remove.mutate(m.id),
                          t('account.remove'),
                          t('common.close'),
                        )
                      }
                    />
                  ) : null}
                </View>
              ))}
              {members.length < sub.plan.maxMembers ? (
                <Button
                  kind="secondary"
                  icon="person-add-outline"
                  title={t('account.invite')}
                  onPress={() => invite.mutate()}
                  loading={invite.isPending}
                />
              ) : null}
              {inviteUrl ? (
                <View style={styles.invite}>
                  <Text variant="caption" selectable>
                    {inviteUrl}
                  </Text>
                  <Button
                    size="sm"
                    icon="share-outline"
                    title={t('mobile.share')}
                    onPress={() => void Share.share({ message: inviteUrl })}
                  />
                </View>
              ) : null}
            </Panel>
          ) : null}
        </>
      )}

      {owner && me.data ? <PaymentMethodsPanel me={me.data} /> : null}
      <PaymentHistoryPanel enabled={status === 'authed'} />
    </BillingScreen>
  );
}

const styles = StyleSheet.create({
  // Tor ekran / katta shrift: "Chiqarish" keyingi qatorga o'tadi, ism harfma-harf bo'linmaydi.
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, minHeight: 48 },
  memberName: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 140 },
  invite: { gap: 8, padding: 12, borderRadius: 12, backgroundColor: colors.surfaceRaised },
});
