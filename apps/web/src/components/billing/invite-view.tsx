'use client';

import { inviteTokenSchema } from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Users, XCircle } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { usePageChrome } from '@/components/layout/page-chrome';
import { Button } from '@/components/ui/button';
import { isApiError } from '@/lib/api/errors';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';
import { billingApi } from './billing-api';
import { useDate, useErrorText } from './shared';

export function InviteView() {
  const t = useTranslations('billing.invite');
  const tc = useTranslations('billing.common');
  usePageChrome(t('title'));
  const locale = useLocale();
  const date = useDate();
  const errorText = useErrorText();
  const router = useRouter();
  const qc = useQueryClient();
  const token = useSearchParams().get('token') ?? '';
  const valid = inviteTokenSchema.safeParse(token).success;
  const authStatus = useAuth((s) => s.status);
  const openLogin = useUi((s) => s.openLogin);

  const preview = useQuery({
    queryKey: ['billing', 'invite', token],
    queryFn: () => billingApi().previewInvite(token),
    enabled: valid && authStatus === 'authenticated',
    retry: false,
  });
  const accept = useMutation({
    mutationFn: () => billingApi().acceptInvite(token),
    onSuccess: async () => {
      toast({ message: t('accepted') });
      await qc.invalidateQueries({ queryKey: ['billing'] });
      router.push('/account/subscription');
    },
    onError: (e) =>
      toast({
        message: isApiError(e) && e.code === 'ALREADY_PREMIUM' ? t('alreadyPremium') : errorText(e),
        tone: 'error',
      }),
  });

  const invalid = !valid || preview.isError;
  const planName = preview.data
    ? (preview.data.planName[locale] ?? preview.data.planName['uz-Latn'] ?? preview.data.planCode)
    : '';

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center px-4 pb-16 pt-10 text-center md:pt-16">
      <span className="mb-6 inline-flex size-20 items-center justify-center rounded-full bg-accent/10 ring-1 ring-accent/30">
        {invalid ? (
          <XCircle className="size-10 text-danger" aria-hidden />
        ) : (
          <Users className="size-10 text-accent" aria-hidden />
        )}
      </span>
      <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">
        {invalid ? t('invalid') : t('title')}
      </h1>
      {authStatus === 'anonymous' && valid ? (
        <>
          <p className="mt-3 text-fg-2">{tc('loginRequired')}</p>
          <Button className="mt-6" onClick={() => openLogin('generic')}>
            {tc('login')}
          </Button>
        </>
      ) : preview.data ? (
        <div role="status" className="flex flex-col items-center">
          <p className="mt-3 text-lg">
            {t('text', { owner: preview.data.ownerName ?? t('someone'), plan: planName })}
          </p>
          <p className="mt-2 text-sm text-fg-3">
            {t('expires', { date: date(preview.data.expiresAt) })}
          </p>
          <Button
            size="lg"
            className="mt-8"
            onClick={() => accept.mutate()}
            loading={accept.isPending}
          >
            {t('accept')}
          </Button>
        </div>
      ) : (
        !invalid && <p className="mt-3 text-fg-2">{tc('loading')}</p>
      )}
    </div>
  );
}
