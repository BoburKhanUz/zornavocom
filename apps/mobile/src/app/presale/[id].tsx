import type { CheckoutProvider, PresalePublicView } from '@zornavo/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { formatDate, formatMoney } from '@/billing/format';
import { BillingScreen, Panel } from '@/billing/ui';
import { Button } from '@/components/ui/Button';
import { Cover } from '@/components/ui/Cover';
import { Icon } from '@/components/ui/Icon';
import { ErrorState } from '@/components/ui/StateViews';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import { payMoreExtra } from '@/presale/api';
import { presaleErrorText } from '@/presale/errors';
import {
  playPreview,
  playPurchased,
  useLocalCheckout,
  usePresaleView,
  useRemind,
  useStorePurchase,
} from '@/presale/hooks';
import { usePresaleT } from '@/presale/i18n';
import { Chip, Countdown, PayMoreChips, useNow, type PayMoreChoice } from '@/presale/ui';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';

/** "Erta tinglash" sahifasi: artist ulashgan havola (`zornavo.com/presale/<id>`) ilovada shu yerda ochiladi. */
export default function PresaleScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const { t } = usePresaleT();
  const q = usePresaleView(id);
  const now = useNow();
  if (q.isError)
    return (
      <BillingScreen title={t('title')}>
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      </BillingScreen>
    );
  if (!q.data) {
    return (
      <BillingScreen title={t('title')}>
        <Skeleton width="100%" height={320} />
      </BillingScreen>
    );
  }
  return (
    <BillingScreen title={t('title')}>
      <PresaleBody v={q.data} now={now} />
    </BillingScreen>
  );
}

function PresaleBody({ v, now }: { v: PresalePublicView; now: number }) {
  const { t, locale } = usePresaleT();
  const authed = useAuth((s) => s.status === 'authed');
  const released = Date.parse(v.premiereAt) <= now;
  const [previewBusy, setPreviewBusy] = useState(false);
  const preview = async () => {
    setPreviewBusy(true);
    try {
      await playPreview(v);
    } catch (e) {
      toast({ message: presaleErrorText(e, t), tone: 'error' });
    } finally {
      setPreviewBusy(false);
    }
  };
  const listen = () =>
    void playPurchased(v.id, v.album.title).catch((e: unknown) =>
      toast({ message: presaleErrorText(e, t), tone: 'error' }),
    );

  return (
    <View style={styles.body}>
      <View style={styles.hero}>
        <Cover uri={v.album.coverUrl} size={220} radius={16} label={v.album.title} />
        <View style={styles.badge}>
          <Icon name="sparkles" size={14} color={colors.onAccent} />
          <Text variant="caption" color={colors.onAccent}>
            {t('badge')}
          </Text>
        </View>
        <Text variant="title" style={styles.center}>
          {v.album.title}
        </Text>
        <Text variant="bodyStrong" color={colors.textSecondary}>
          {v.artist.name}
        </Text>
        <Text variant="caption">{t('supporters', { count: v.supportersCount })}</Text>
      </View>

      {released ? (
        <Text variant="bodyStrong" style={styles.center}>
          {t('premiered')}
        </Text>
      ) : (
        <Countdown premiereAt={v.premiereAt} now={now} />
      )}

      {v.previewTrack && !v.me?.purchased && !released ? (
        <Button
          kind="secondary"
          icon="play"
          title={t('preview', { seconds: v.previewSeconds })}
          loading={previewBusy}
          onPress={() => void preview()}
          testID="presale-preview"
        />
      ) : null}

      {v.status === 'cancelled' ? (
        <Panel>
          <Text variant="body">{t('cancelled')}</Text>
        </Panel>
      ) : v.me?.purchased ? (
        <Panel style={styles.gap}>
          <View style={styles.rowCenter}>
            <Icon name="ribbon" size={20} color={colors.accent} />
            <Text variant="subheading">
              {t('purchased', { number: v.me.supporterNumber ?? '' })}
            </Text>
          </View>
          <Button icon="play" title={t('listen')} onPress={listen} size="lg" fullWidth />
        </Panel>
      ) : v.me?.isOwner ? (
        <Panel>
          <Text variant="body">{t('owner')}</Text>
        </Panel>
      ) : released ? (
        <Button
          icon="play"
          title={t('listen')}
          onPress={() => router.push(`/album/${v.album.id}`)}
          size="lg"
          fullWidth
        />
      ) : v.status === 'ended' ? (
        <Panel>
          <Text variant="body">{t('ended')}</Text>
        </Panel>
      ) : v.status !== 'live' ? (
        <Panel>
          <Text variant="body">{t('notStarted', { date: formatDate(v.startsAt) })}</Text>
        </Panel>
      ) : !authed ? (
        <Button title={t('loginToBuy')} onPress={() => router.push('/login')} size="lg" fullWidth />
      ) : v.purchase.channel === 'local' ? (
        <LocalPurchase v={v} locale={locale} />
      ) : v.purchase.channel === 'web_only' ? (
        // Do'kon qoidalari: tashqi xaridga havola ham, narx ham ko'rsatilmaydi — faqat holat matni.
        <Panel>
          <View style={styles.gap} testID="presale-web-only">
            <Text variant="subheading">{t('webOnly')}</Text>
            <Text variant="body">{t('webOnlyText')}</Text>
          </View>
        </Panel>
      ) : (
        <StorePurchase v={v} />
      )}

      {authed && !released && !v.me?.purchased && !v.me?.isOwner && v.status !== 'cancelled' ? (
        <RemindButton v={v} />
      ) : null}
    </View>
  );
}

function LocalPurchase({ v, locale }: { v: PresalePublicView; locale: string }) {
  const { t } = usePresaleT();
  const [choice, setChoice] = useState<PayMoreChoice>(null);
  const [provider, setProvider] = useState<CheckoutProvider | null>(
    v.purchase.providers[0] ?? null,
  );
  const checkout = useLocalCheckout(v.id);
  const extra = v.allowPayMore ? payMoreExtra(v.effectivePriceUzs, v.payMoreMaxUzs, choice) : 0;
  const money = (uzs: number) => formatMoney(uzs * 100, locale);
  return (
    <Panel style={styles.gap}>
      <Text variant="display" color={colors.accent}>
        {t('price', { amount: money(v.effectivePriceUzs) })}
      </Text>
      {v.allowPayMore ? (
        <PayMoreChips multipliers={v.payMoreMultipliers} value={choice} onChange={setChoice} />
      ) : null}
      <View style={styles.gapSm}>
        <Text variant="label">{t('provider')}</Text>
        <View style={styles.wrap}>
          {v.purchase.providers.map((p) => (
            <Chip
              key={p}
              label={t(`providers.${p}`)}
              selected={provider === p}
              onPress={() => setProvider(p)}
            />
          ))}
        </View>
      </View>
      {extra > 0 ? (
        <Text variant="bodyStrong">
          {t('total', { amount: money(v.effectivePriceUzs + extra) })}
        </Text>
      ) : null}
      <Button
        testID="presale-buy"
        size="lg"
        fullWidth
        title={t('buy')}
        disabled={!provider}
        loading={checkout.isPending}
        onPress={() =>
          provider &&
          checkout.mutate(
            { provider, payMoreUzs: extra },
            { onError: (e) => toast({ message: presaleErrorText(e, t), tone: 'error' }) },
          )
        }
      />
    </Panel>
  );
}

function StorePurchase({ v }: { v: PresalePublicView }) {
  const { t } = usePresaleT();
  const buy = useStorePurchase(v.id);
  const productId = v.purchase.storeProductId;
  return (
    <Panel style={styles.gap}>
      <Button
        testID="presale-buy-store"
        size="lg"
        fullWidth
        title={t('buyStore')}
        disabled={!productId}
        loading={buy.isPending}
        onPress={() =>
          productId &&
          buy.mutate(productId, {
            onSuccess: (s) => {
              if (s.status === 'paid')
                toast({
                  message: t('return.paid', { number: s.supporterNumber ?? '' }),
                  tone: 'success',
                });
            },
            onError: (e) => toast({ message: presaleErrorText(e, t), tone: 'error' }),
          })
        }
      />
      <Text variant="caption">{t('storeHint')}</Text>
    </Panel>
  );
}

function RemindButton({ v }: { v: PresalePublicView }) {
  const { t } = usePresaleT();
  const remind = useRemind(v.id);
  const on = remind.isPending ? Boolean(remind.variables) : Boolean(v.me?.reminded);
  return (
    <Button
      kind="ghost"
      icon={on ? 'notifications' : 'notifications-outline'}
      title={on ? t('reminded') : t('remind')}
      onPress={() => remind.mutate(!on)}
    />
  );
}

const styles = StyleSheet.create({
  body: { gap: 20 },
  hero: { alignItems: 'center', gap: 6 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.accent,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    marginTop: 8,
  },
  center: { textAlign: 'center' },
  gap: { gap: 14 },
  gapSm: { gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
