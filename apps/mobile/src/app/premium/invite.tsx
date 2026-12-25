import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';
import { ApiError } from '@/api/errors';
import { billingApi, extractInviteToken } from '@/billing/api';
import { formatDate } from '@/billing/format';
import { useBillingT } from '@/billing/i18n';
import { BillingScreen, Panel, useBillingError } from '@/billing/ui';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors, noOutline, radius } from '@/theme';

/** Oila/duo taklifi: havoladagi token (yoki qo'lda joylashtirilgan havola) bilan qabul qilish. */
export default function InviteScreen() {
  const { t, locale } = useBillingT();
  const errorText = useBillingError();
  const qc = useQueryClient();
  const status = useAuth((s) => s.status);
  const params = useLocalSearchParams<{ token?: string }>();
  const [input, setInput] = useState(params.token ?? '');
  const token = extractInviteToken(input);
  const preview = useQuery({
    queryKey: ['billing', 'invite', token],
    queryFn: () => billingApi().previewInvite(token!),
    enabled: Boolean(token) && status === 'authed',
    retry: false,
  });
  const accept = useMutation({
    mutationFn: () => billingApi().acceptInvite(token!),
    onSuccess: async () => {
      toast({ message: t('invite.accepted'), tone: 'success' });
      await qc.invalidateQueries({ queryKey: ['billing'] });
      router.replace('/premium/subscription');
    },
    onError: (e) =>
      toast({
        message:
          e instanceof ApiError && e.code === 'ALREADY_PREMIUM'
            ? t('invite.alreadyPremium')
            : errorText(e),
        tone: 'error',
      }),
  });

  if (status !== 'authed') {
    return (
      <BillingScreen title={t('invite.title')}>
        <Text variant="body">{t('common.loginRequired')}</Text>
        <Button title={t('common.login')} onPress={() => router.push('/login')} />
      </BillingScreen>
    );
  }
  const planName = preview.data
    ? (preview.data.planName[locale] ?? preview.data.planName['uz-Latn'] ?? preview.data.planCode)
    : '';
  return (
    <BillingScreen title={t('invite.title')}>
      <Panel>
        <Text variant="label">{t('mobile.paste')}</Text>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder={t('mobile.pastePlaceholder')}
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={t('mobile.paste')}
          style={[styles.input, noOutline]}
        />
      </Panel>
      {token && preview.isError ? (
        <Text variant="bodyStrong" color={colors.error}>
          {t('invite.invalid')}
        </Text>
      ) : null}
      {preview.data ? (
        <Panel>
          <Text variant="subheading">
            {t('invite.text', {
              owner: preview.data.ownerName ?? t('invite.someone'),
              plan: planName,
            })}
          </Text>
          <Text variant="caption">
            {t('invite.expires', { date: formatDate(preview.data.expiresAt) })}
          </Text>
          <Button
            size="lg"
            title={t('invite.accept')}
            onPress={() => accept.mutate()}
            loading={accept.isPending}
          />
        </Panel>
      ) : null}
    </BillingScreen>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    color: colors.text,
    fontSize: 15,
  },
});
