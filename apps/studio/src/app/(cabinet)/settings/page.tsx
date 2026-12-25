'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { Landmark, Lock, LogOut, ShieldCheck, ShieldOff } from 'lucide-react';
import { bankDetailsSchema, type BankDetails, type TotpSetupResult } from '@zornavo/shared';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  OtpInput,
  PageHeader,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  formatDateTime,
  RecoveryCodesCard,
  RecoveryCodesList,
  toast,
  useStepUp,
  validationText,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage, getApi } from '@/lib/api';
import { useSession } from '@/components/session';
import { LabelProfileCard } from '@/components/label-profile';
import { MyLabelsCard } from '@/components/publisher';

function TwoFactor() {
  const { t, locale } = useT();
  const { ctx } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const [setup, setSetup] = useState<TotpSetupResult | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const loadRecovery = useCallback(() => api.recoveryStatus(), [api]);
  const regenerateRecovery = useCallback(
    async () => ((await stepUp('mfa.recovery_codes')) ? api.regenerateRecoveryCodes() : null),
    [api, stepUp],
  );
  useEffect(() => {
    if (setup)
      void QRCode.toDataURL(setup.otpauthUrl, {
        margin: 1,
        width: 200,
        color: { dark: '#09090b', light: '#ffffff' },
      }).then(setQr);
  }, [setup]);
  const start = useMutation({
    mutationFn: () => api.totpSetup(),
    onSuccess: setSetup,
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const enable = useMutation({
    mutationFn: () => api.totpEnable(code),
    onError: (e) => toast.error(errorMessage(t, e)),
    onSuccess: (recovery) => {
      setCodes(recovery);
      setSetup(null);
      setCode('');
      toast.success(t('settings.twofaEnabled'));
      void qc.invalidateQueries({ queryKey: ['studio-context'] });
    },
  });
  const disable = useMutation({
    mutationFn: () => api.totpDisable(),
    onError: (e) => toast.error(errorMessage(t, e)),
    onSuccess: () => {
      toast.success(t('settings.twofaDisabled'));
      void qc.invalidateQueries({ queryKey: ['studio-context'] });
    },
  });
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-accent" /> {t('settings.twofaTitle')}
          </span>
        }
        description={t('settings.twofaBody')}
        action={
          <Badge tone={ctx.totpEnabled ? 'success' : 'neutral'} dot>
            {ctx.totpEnabled ? t('settings.twofaOn') : t('settings.twofaOff')}
          </Badge>
        }
      />
      <CardBody className="flex flex-col gap-4">
        {/* W35: yangi kodlar bir marta — nusxa / .txt yuklab olish, "saqladim" tasdig'i. */}
        {codes && (
          <RecoveryCodesList codes={codes} product="Studio" onDone={() => setCodes(null)} />
        )}
        {ctx.totpEnabled && !setup && !codes && (
          <RecoveryCodesCard
            load={loadRecovery}
            regenerate={regenerateRecovery}
            product="Studio"
            locale={locale}
          />
        )}
        {setup ? (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-[auto_minmax(0,1fr)]">
            <div className="flex flex-col items-center gap-2">
              <p className="self-start text-sm font-medium text-fg sm:hidden">
                {t('settings.scanQr')}
              </p>
              {qr ? (
                <img src={qr} alt="QR" width={200} height={200} className="rounded-lg" />
              ) : (
                <Skeleton className="size-[200px]" />
              )}
            </div>
            <div className="flex flex-col gap-4">
              <p className="hidden text-sm font-medium text-fg sm:block">{t('settings.scanQr')}</p>
              <div>
                <p className="text-xs text-fg-subtle">{t('settings.manualKey')}</p>
                <code className="mt-1 block break-all rounded-md bg-white/5 px-3 py-2 font-mono text-sm text-fg">
                  {setup.secret}
                </code>
              </div>
              <p className="text-sm font-medium text-fg">{t('settings.enterCode')}</p>
              <OtpInput
                value={code}
                onChange={setCode}
                label={t('auth.code')}
                onComplete={() => undefined}
              />
              <div className="flex gap-2">
                <Button
                  onClick={() => enable.mutate()}
                  disabled={code.length !== 6}
                  loading={enable.isPending}
                >
                  {t('settings.enable')}
                </Button>
                <Button variant="ghost" onClick={() => setSetup(null)}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          </div>
        ) : ctx.totpEnabled ? (
          <Button
            variant="secondary"
            className="self-start"
            loading={disable.isPending}
            onClick={async () => (await stepUp('2fa.disable')) && disable.mutate()}
          >
            <ShieldOff /> {t('settings.disable')}
          </Button>
        ) : (
          <Button className="self-start" loading={start.isPending} onClick={() => start.mutate()}>
            <ShieldCheck /> {t('settings.enable')}
          </Button>
        )}
      </CardBody>
    </Card>
  );
}

const BANK_STATUS_TONE = {
  pending_verification: 'warning',
  verified: 'success',
  rejected: 'danger',
  disabled: 'neutral',
} as const;

function Payout() {
  const { t, locale } = useT();
  const { can } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const q = useQuery({
    queryKey: ['bank'],
    queryFn: () => api.bankDetails(),
    enabled: can('bank.edit'),
  });
  const [editing, setEditing] = useState(false);
  const form = useForm<BankDetails>({
    resolver: zodResolver(bankDetailsSchema),
    defaultValues: { holderName: '', bankName: '', account: '', mfo: '', inn: '' },
    mode: 'onBlur',
  });
  const save = useMutation({
    mutationFn: (v: BankDetails) => api.updateBankDetails(v),
    onSuccess: (masked) => {
      qc.setQueryData(['bank'], masked);
      setEditing(false);
      form.reset();
      toast.success(t('settings.bankSaved'));
    },
  });
  if (!can('bank.edit'))
    return (
      <Callout tone="info" icon={<Lock />}>
        {t('settings.bankLocked')}
      </Callout>
    );
  const e = form.formState.errors;
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Landmark className="size-5 text-accent" /> {t('settings.bankTitle')}
          </span>
        }
        description={t('settings.bankBody')}
      />
      <CardBody>
        {q.isLoading ? (
          <Skeleton className="h-20" />
        ) : editing ? (
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={form.handleSubmit((v) => save.mutate(v))}
            noValidate
            autoComplete="off"
          >
            <Field
              label={t('onboarding.holderName')}
              error={validationText(t, e.holderName?.message)}
            >
              <Input {...form.register('holderName')} />
            </Field>
            <Field label={t('onboarding.bankName')} error={validationText(t, e.bankName?.message)}>
              <Input {...form.register('bankName')} />
            </Field>
            <Field
              className="sm:col-span-2"
              label={t('onboarding.account')}
              hint={t('onboarding.accountHint')}
              error={validationText(t, e.account?.message)}
            >
              <Input
                {...form.register('account', { setValueAs: (v: string) => v.replace(/\s/g, '') })}
                inputMode="numeric"
                className="tabular tracking-wider"
              />
            </Field>
            <Field
              label={t('onboarding.mfo')}
              optionalLabel={t('common.optional')}
              error={validationText(t, e.mfo?.message)}
            >
              <Input {...form.register('mfo')} inputMode="numeric" />
            </Field>
            <Field
              label={t('onboarding.inn')}
              optionalLabel={t('common.optional')}
              error={validationText(t, e.inn?.message)}
            >
              <Input {...form.register('inn')} inputMode="numeric" />
            </Field>
            <p className="text-xs text-fg-subtle sm:col-span-2">{t('onboarding.bankSecure')}</p>
            <div className="flex gap-2 sm:col-span-2">
              <Button type="submit" loading={save.isPending}>
                {t('common.save')}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            {q.data ? (
              <div className="flex items-center gap-4 rounded-xl border border-line bg-gradient-to-br from-white/[0.04] to-transparent p-4">
                <span className="flex size-11 items-center justify-center rounded-lg bg-accent/15 text-accent">
                  <Landmark className="size-5" />
                </span>
                <div>
                  <p className="font-semibold text-fg">{q.data.bankName}</p>
                  <p className="tabular font-mono text-sm tracking-wider text-fg-muted">
                    {q.data.accountMasked}
                  </p>
                  <p className="text-xs text-fg-subtle">
                    {q.data.holderName} ·{' '}
                    {t('settings.updatedAt', { date: formatDateTime(q.data.updatedAt, locale) })}
                  </p>
                  {q.data.status && (
                    <div className="mt-2 flex flex-col gap-1" role="status">
                      <Badge tone={BANK_STATUS_TONE[q.data.status]} className="self-start">
                        {t(`settings.bankStatus.${q.data.status}`)}
                      </Badge>
                      <p className="max-w-md text-xs text-fg-muted">
                        {t(`settings.bankStatusHint.${q.data.status}`)}
                      </p>
                      {q.data.status === 'rejected' && q.data.rejectionReason && (
                        <p
                          className="max-w-md rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-fg"
                          data-testid="bank-rejection-reason"
                        >
                          <span className="font-semibold">
                            {t('settings.bankRejectionReason')}:
                          </span>{' '}
                          {q.data.rejectionReason}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-sm text-fg-muted">{t('settings.noBank')}</p>
            )}
            <div className="flex flex-col items-start gap-1 sm:items-end">
              <Button
                variant="secondary"
                onClick={async () => (await stepUp('bank.update')) && setEditing(true)}
              >
                <Lock /> {q.data ? t('settings.change') : t('settings.addBank')}
              </Button>
              <span className="text-xs text-fg-subtle">{t('settings.stepUpNote')}</span>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

const TABS = ['security', 'payout', 'label', 'labels'] as const;

function SettingsInner() {
  const { t } = useT();
  const { mode } = useSession();
  const params = useSearchParams();
  const tab = params.get('tab');
  const initial =
    (TABS as readonly string[]).includes(tab ?? '') &&
    !(tab === 'label' && mode !== 'label') &&
    !(tab === 'labels' && mode !== 'artist')
      ? tab!
      : 'security';
  return (
    <>
      <PageHeader title={t('settings.title')} description={t('settings.subtitle')} />
      <Tabs defaultValue={initial} className="max-w-4xl">
        <TabsList>
          <TabsTrigger value="security">{t('settings.tabSecurity')}</TabsTrigger>
          <TabsTrigger value="payout">{t('settings.tabPayout')}</TabsTrigger>
          {mode === 'label' && <TabsTrigger value="label">{t('labelsX.profileTab')}</TabsTrigger>}
          {mode === 'artist' && (
            <TabsTrigger value="labels">{t('publisher.labelsTitle')}</TabsTrigger>
          )}
        </TabsList>
        {mode === 'label' && (
          <TabsContent value="label">
            <LabelProfileCard />
          </TabsContent>
        )}
        {mode === 'artist' && (
          <TabsContent value="labels">
            <MyLabelsCard />
          </TabsContent>
        )}
        <TabsContent value="security" className="flex flex-col gap-4">
          <TwoFactor />
          <Card>
            <CardHeader
              title={t('settings.sessionsTitle')}
              description={t('settings.sessionsBody')}
            />
            <CardBody>
              <Button
                variant="secondary"
                onClick={() => toast.success(t('settings.sessionsEnded'))}
              >
                <LogOut /> {t('settings.endSessions')}
              </Button>
            </CardBody>
          </Card>
        </TabsContent>
        <TabsContent value="payout">
          <Payout />
        </TabsContent>
      </Tabs>
    </>
  );
}

export default function SettingsPage() {
  return (
    <Suspense>
      <SettingsInner />
    </Suspense>
  );
}
