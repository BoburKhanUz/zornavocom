import { qualityKbps, type CheckoutProvider, type PromoValidateResponse } from '@zornavo/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, StyleSheet, TextInput, View } from 'react-native';
import { billingApi, isSafeRedirect, newIdempotencyKey } from '@/billing/api';
import { formatMoney } from '@/billing/format';
import { useBillingT } from '@/billing/i18n';
import { BillingScreen, Panel, useBillingError } from '@/billing/ui';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { usePublicSettings } from '@/features/listener/clientConfig';
import { useAuth } from '@/stores/auth';
import { colors, noOutline, radius } from '@/theme';
import { useTranslation } from 'react-i18next';
import { TrialBanner } from '@/components/premium/FreeTierBanners';
import { PlanComparison } from '@/components/premium/PlanComparison';

const FEATURES: [string, IconName][] = [
  ['adFree', 'megaphone-outline'],
  ['quality', 'speedometer-outline'],
  ['offline', 'download-outline'],
  ['skips', 'play-skip-forward-outline'],
  ['earlyAccess', 'sparkles-outline'],
  ['family', 'people-outline'],
];

export default function PremiumScreen() {
  const { t, locale } = useBillingT();
  // I-8: "Yuqori sifat (N kbit/s)" — `premium_max_quality` sozlamasi va yagona kbps jadvalidan.
  const publicSettings = usePublicSettings();
  const { t: lt } = useTranslation('listener');
  const premiumKbps = qualityKbps(publicSettings.premium_max_quality);
  const quality =
    premiumKbps === null
      ? { key: 'paywall.features.qualityLossless', params: {} }
      : { key: 'paywall.features.quality', params: { kbps: premiumKbps } };
  const errorText = useBillingError();
  const status = useAuth((s) => s.status);
  const plans = useQuery({ queryKey: ['billing', 'plans'], queryFn: () => billingApi().plans() });
  const me = useQuery({
    queryKey: ['billing', 'me'],
    queryFn: () => billingApi().me(),
    enabled: status === 'authed',
  });
  const [period, setPeriod] = useState<'month' | 'year'>('month');
  const [planCode, setPlanCode] = useState('individual');
  const [provider, setProvider] = useState<CheckoutProvider>('payme');
  const [promo, setPromo] = useState('');
  const [promoResult, setPromoResult] = useState<
    (PromoValidateResponse & { code: string; priceId: string }) | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const idem = useRef<{ sig: string; key: string } | null>(null);
  const pendingPayment = useRef<string | null>(null);

  const selected = useMemo(() => {
    const plan = plans.data?.plans.find((p) => p.code === planCode) ?? plans.data?.plans[0];
    const price = plan?.prices.find((p) => p.period === period) ?? plan?.prices[0];
    return plan && price ? { plan, price } : null;
  }, [plans.data, planCode, period]);

  // Brauzerdagi to'lovdan qaytganda holat ekraniga o'tish (deep link'siz ham ishlaydi).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && pendingPayment.current) {
        const id = pendingPayment.current;
        pendingPayment.current = null;
        router.replace({ pathname: '/premium/return', params: { paymentId: id } });
      }
    });
    return () => sub.remove();
  }, []);

  const promoCode = promo.trim().toUpperCase();
  // Natija faqat shu kod va shu narx uchun amal qiladi (tarif o'zgarsa qayta tekshiriladi).
  const promoApplied =
    promoResult && promoResult.code === promoCode && promoResult.priceId === selected?.price.id
      ? promoResult
      : null;
  const validatePromo = useMutation({
    mutationFn: () => billingApi().validatePromo(promoCode, selected!.price.id),
    onSuccess: (r) => setPromoResult({ ...r, code: promoCode, priceId: selected!.price.id }),
    onError: (e) => setError(errorText(e)),
  });
  const applyPromo = () => {
    setError(null);
    if (status !== 'authed') return router.push('/login');
    if (promoCode && selected) validatePromo.mutate();
  };

  const freeMode = plans.data?.allFreeMode ?? false;
  const hasPremium =
    me.data?.entitlement.source === 'subscription' || me.data?.entitlement.source === 'family';
  const trialDays =
    selected && (status !== 'authed' || (me.data?.trialAvailable ?? true))
      ? selected.price.trialDays
      : 0;

  const payAmount = promoApplied?.valid
    ? promoApplied.finalAmountMinor
    : (selected?.price.amountMinor ?? 0);

  const checkout = useMutation({
    mutationFn: () => {
      // Bir xil tanlov uchun qayta urinish — bir xil Idempotency-Key (takroriy to'lov yaratilmaydi).
      // Tekshirilib yaroqsiz chiqqan kod yuborilmaydi; tekshirilmagan kodni server o'zi tekshiradi.
      const sentPromo = promoApplied
        ? promoApplied.valid
          ? promoApplied.code
          : undefined
        : promoCode || undefined;
      const input = {
        planPriceId: selected!.price.id,
        provider,
        promoCode: sentPromo,
        useTrial: trialDays > 0,
      };
      const sig = JSON.stringify(input);
      if (idem.current?.sig !== sig) idem.current = { sig, key: newIdempotencyKey() };
      return billingApi().checkout(input, idem.current.key);
    },
    onSuccess: async (r) => {
      if (r.kind === 'activated') return router.replace('/premium/subscription');
      if (!isSafeRedirect(r.redirectUrl)) return setError(errorText(null));
      pendingPayment.current = r.paymentId;
      await Linking.openURL(r.redirectUrl);
    },
    onError: (e) => setError(errorText(e)),
  });

  const submit = () => {
    setError(null);
    if (status !== 'authed') return router.push('/login');
    checkout.mutate();
  };

  if (plans.isError)
    return (
      <BillingScreen title={t('paywall.title')}>
        <ErrorState error={plans.error} onRetry={() => void plans.refetch()} />
      </BillingScreen>
    );

  return (
    <BillingScreen title={t('paywall.title')}>
      <View testID="screen-premium" style={styles.hero}>
        <View style={styles.crown}>
          <Icon name="diamond" size={28} color={colors.onAccent} />
        </View>
        <Text variant="display">{t('paywall.title')}</Text>
        <Text variant="body">{t('paywall.subtitle')}</Text>
      </View>

      {freeMode ? (
        <Panel style={styles.freeMode}>
          <Text variant="subheading" color={colors.accent}>
            {t('paywall.freeModeTitle')}
          </Text>
          <Text variant="body">{t('paywall.freeModeText')}</Text>
          <Button title={t('paywall.freeModeCta')} onPress={() => router.replace('/')} />
        </Panel>
      ) : null}
      {hasPremium && !freeMode ? (
        <Panel>
          <Text variant="bodyStrong">{t('paywall.alreadyPremium')}</Text>
          <Button
            kind="secondary"
            size="sm"
            title={t('paywall.manage')}
            onPress={() => router.push('/premium/subscription')}
          />
        </Panel>
      ) : null}

      {!freeMode ? <TrialBanner /> : null}
      {!freeMode && status !== 'authed' && publicSettings.welcome_trial_days > 0 ? (
        <Panel style={styles.freeMode}>
          <Text variant="subheading" color={colors.accent}>
            {lt('freeTierTrial.offer', { days: publicSettings.welcome_trial_days })}
          </Text>
          <Text variant="body">{lt('freeTierTrial.offerText')}</Text>
          <Button
            title={lt('freeTierUpsell.ctaTrial', { days: publicSettings.welcome_trial_days })}
            onPress={() => router.push('/login')}
          />
        </Panel>
      ) : null}

      <View
        style={styles.segment}
        accessibilityRole="radiogroup"
        accessibilityLabel={t('paywall.periodLabel')}
      >
        {(['month', 'year'] as const).map((p) => (
          <PressableScale
            key={p}
            accessibilityRole="radio"
            accessibilityState={{ checked: period === p }}
            onPress={() => setPeriod(p)}
            hitSlop={{ top: 2, bottom: 2 }}
            style={[
              styles.segmentItem,
              p === 'year' && styles.segmentLong,
              period === p && styles.segmentActive,
            ]}
          >
            <Text variant="label" color={period === p ? colors.onAccent : colors.textSecondary}>
              {p === 'month'
                ? t('paywall.monthly')
                : `${t('paywall.yearly')} · ${t('paywall.yearlySave')}`}
            </Text>
          </PressableScale>
        ))}
      </View>

      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('paywall.choose')}
        style={styles.plans}
      >
        {(plans.data?.plans ?? []).map((plan) => {
          const price = plan.prices.find((p) => p.period === period) ?? plan.prices[0]!;
          const active = selected?.plan.id === plan.id;
          return (
            <PressableScale
              key={plan.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={`${t(`plans.${plan.code}`)}, ${formatMoney(price.amountMinor, locale)} ${t('common.currency')}`}
              onPress={() => setPlanCode(plan.code)}
              style={[styles.plan, active && styles.planActive]}
              scaleTo={0.98}
            >
              <View style={styles.planHead}>
                <Text variant="subheading">{t(`plans.${plan.code}`)}</Text>
                <Icon
                  name={active ? 'checkmark-circle' : 'ellipse-outline'}
                  size={24}
                  color={active ? colors.accent : colors.textMuted}
                />
              </View>
              <Text variant="caption">{t('paywall.members', { count: plan.maxMembers })}</Text>
              <Text variant="title">
                {formatMoney(price.amountMinor, locale)}{' '}
                <Text variant="caption">
                  {t('common.currency')}
                  {price.period === 'year' ? t('common.perYear') : t('common.perMonth')}
                </Text>
              </Text>
              {trialDays > 0 && !freeMode ? (
                <Text variant="caption" color={colors.accent}>
                  {t('paywall.trialBadge', { count: price.trialDays, days: price.trialDays })}
                </Text>
              ) : null}
            </PressableScale>
          );
        })}
      </View>

      <Panel>
        <Text variant="subheading">{t('paywall.featuresTitle')}</Text>
        {FEATURES.map(([k, icon]) => (
          <View key={k} style={styles.feature}>
            <Icon name={icon} size={20} color={colors.accent} />
            <Text variant="body" style={styles.flex}>
              {k === 'quality' ? t(quality.key, quality.params) : t(`paywall.features.${k}`)}
            </Text>
          </View>
        ))}
      </Panel>

      <PlanComparison />

      <Panel>
        <Text variant="label">{t('paywall.payWith')}</Text>
        <View
          style={styles.providers}
          accessibilityRole="radiogroup"
          accessibilityLabel={t('paywall.payWith')}
        >
          {(plans.data?.providers ?? []).map((p) => (
            <PressableScale
              key={p}
              accessibilityRole="radio"
              accessibilityState={{ checked: provider === p, disabled: freeMode }}
              disabled={freeMode}
              onPress={() => setProvider(p)}
              style={[styles.provider, provider === p && styles.providerActive]}
            >
              <Text variant="label" numberOfLines={1}>
                {t(`providers.${p}`)}
              </Text>
            </PressableScale>
          ))}
        </View>
        <Text variant="label">{t('paywall.promoLabel')}</Text>
        <View style={styles.promoRow}>
          <TextInput
            value={promo}
            onChangeText={(v) => setPromo(v.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40))}
            placeholder={t('paywall.promoPlaceholder')}
            placeholderTextColor={colors.textMuted}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!freeMode}
            onSubmitEditing={applyPromo}
            accessibilityLabel={t('paywall.promoLabel')}
            style={[styles.input, styles.flex, noOutline]}
          />
          <Button
            kind="secondary"
            size="sm"
            title={t('paywall.promoApply')}
            onPress={applyPromo}
            loading={validatePromo.isPending}
            disabled={freeMode || !promoCode || !selected}
            testID="promo-apply"
          />
        </View>
        {promoApplied ? (
          <Text
            variant="caption"
            color={promoApplied.valid ? colors.success : colors.error}
            accessibilityLiveRegion="polite"
          >
            {!promoApplied.valid
              ? t('paywall.promoInvalid')
              : promoApplied.extraDays > 0
                ? t('paywall.promoExtraDays', { days: promoApplied.extraDays })
                : t('paywall.promoValid', {
                    amount: formatMoney(promoApplied.discountMinor, locale),
                  })}
          </Text>
        ) : null}
        <View style={styles.total}>
          <Text variant="body">{t('paywall.total')}</Text>
          <Text variant="heading">
            {t('common.sum', { amount: trialDays > 0 ? '0' : formatMoney(payAmount, locale) })}
          </Text>
        </View>
        {error ? (
          <Text variant="caption" color={colors.error} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <Button
          size="lg"
          fullWidth
          title={
            trialDays > 0
              ? t('paywall.startTrial')
              : t('paywall.pay', { amount: formatMoney(payAmount, locale) })
          }
          onPress={submit}
          loading={checkout.isPending}
          disabled={freeMode || hasPremium || !selected}
        />
        <Text variant="caption">{t('mobile.browserNote')}</Text>
        <Text variant="caption" style={styles.muted}>
          {t('paywall.secureNote')}
        </Text>
      </Panel>
    </BillingScreen>
  );
}

const styles = StyleSheet.create({
  hero: { gap: 10, paddingVertical: 8 },
  crown: {
    width: 56,
    height: 56,
    borderRadius: radius.lg,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  freeMode: { borderColor: colors.accent },
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 999,
    padding: 4,
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  // Uzun tarjima (ru: "Ежегодно · 2 мес. бесплатно") 320 dp da ikki qatorga o'raladi.
  segmentItem: {
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: 999,
    justifyContent: 'center',
  },
  segmentLong: { flexShrink: 1 },
  segmentActive: { backgroundColor: colors.accent },
  plans: { gap: 12 },
  plan: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 6,
  },
  planActive: { borderColor: colors.accent, backgroundColor: '#facc1512' },
  planHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  providers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  provider: {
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
  providerActive: { borderColor: colors.accent, backgroundColor: '#facc1514' },
  promoRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    minHeight: 44,
    // Web'da <input> o'z eng kichik kengligidan torayolmaydi va "Qo'llash" ekrandan chiqib ketardi.
    minWidth: 0,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    color: colors.text,
    fontSize: 15,
  },
  total: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: 12,
  },
  muted: { color: colors.textMuted },
});
