'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, MessageSquareText, ShieldCheck } from 'lucide-react';
import {
  PAYMENT_FEE_PROVIDERS,
  REVENUE_TAX_MODES,
  ANNOUNCEMENT_TEXT_REQUIRED,
  LOCALES,
  platformSettingsSchema,
  SMS_PROVIDERS,
  type PlatformSettings,
} from '@zornavo/shared';
import {
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  Field,
  Input,
  LOCALE_LABELS,
  PageHeader,
  Select,
  Skeleton,
  SortableList,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
  tPlural,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { toSettingChanges } from '@/lib/settings-map';
import {
  firstErrorPath,
  SETTINGS_FIELDS,
  settingsErrorSummary,
  type SettingsTab,
} from '@/lib/settings-fields';
import { errorText } from '@/lib/api-ext/error-text';
import { payoutRequestsApi } from '@/lib/api-ext/payout-requests';
import { OqimSettingsPanel } from '@/components/oqim/oqim-settings';
import { AppPromoCard } from '@/components/settings/app-promo-card';
import { GuestAccessCard } from '@/components/settings/guest-access-card';
import { useSession } from '@/components/session';

const SMS_LABELS = {
  eskiz: 'Eskiz',
  playmobile: 'Playmobile',
  onlinegroup: 'OnlineGroup (sms.onlinegroup.uz)',
} as const;

export default function SettingsPage() {
  const { t, locale } = useT();
  const [tab, setTab] = useState<SettingsTab>('playback');
  const api = getApi();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const { can } = useSession();
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api.settings() });
  // Yagona super admin sozlama so'rovini o'zi tasdiqlaydi (2FA kodi bilan) — matn va havola shunga mos.
  const boot = useQuery({
    queryKey: ['approval-bootstrap'],
    queryFn: () => payoutRequestsApi().bootstrap(),
  });
  const selfApprove = !!boot.data?.actions.includes('settings.update');
  // Zod 4 + resolvers v5: forma qiymati — sxemaning kirish turi (default'li maydonlar ixtiyoriy), submit — chiqish turi.
  const form = useForm<z.input<typeof platformSettingsSchema>, unknown, PlatformSettings>({
    resolver: zodResolver(platformSettingsSchema),
    mode: 'onChange',
  });
  useEffect(() => {
    if (q.data) form.reset(q.data);
  }, [q.data, form]);
  const { errors, isDirty, dirtyFields, isSubmitting } = form.formState;
  const num = { setValueAs: (v: string) => (v === '' ? NaN : Number(v)) };

  const count = (key: 'settings.requestCount' | 'settings.settingCount', n: number) =>
    tPlural(t as (k: string, v?: Record<string, string | number>) => string, locale, key, n);

  const save = form.handleSubmit(
    async (v) => {
      if (!(await stepUp('settings.update'))) return;
      const { changes, unsupported } = toSettingChanges(Object.keys(dirtyFields), v);
      if (unsupported.length)
        toast.warning(
          t('settings.unsupported', {
            fields: unsupported.map((f) => t(SETTINGS_FIELDS[f].label)).join(', '),
          }),
        );
      if (!changes.length) return;
      // Oddiy kalitlar darhol qo'llanadi (200); sezgirlari (SMS budjeti, OTP chegaralari, ...) — 202, boshqa admin tasdig'iga.
      let r;
      try {
        r = await api.updateSettings(changes);
      } catch (e) {
        toast.error(errorText(e, t));
        return;
      }
      void qc.invalidateQueries({ queryKey: ['res', 'approvals'] });
      void qc.invalidateQueries({ queryKey: ['settings'] });
      form.reset(v);
      if (r.pending.length) {
        const body = t('settings.sentForApprovalBody', {
          requests: count('settings.requestCount', r.pending.length),
          settings: count('settings.settingCount', r.pendingKeys.length || r.pending.length),
        });
        const applied = r.applied.length
          ? `${t('settings.appliedNow', { settings: count('settings.settingCount', r.applied.length) })} `
          : '';
        toast.success(t('settings.sentForApproval'), {
          description: applied + (selfApprove ? t('settings.selfApproveNext') : body),
        });
      } else toast.success(t('settings.saved'));
    },
    (errs) => {
      // Xato maydon boshqa tabda bo'lishi mumkin — o'sha tabga o'tamiz, maydonga fokus, toastda odamga tushunarli nomlar.
      const { tab: errTab, labels } = settingsErrorSummary(Object.keys(errs));
      if (errTab) setTab(errTab);
      const path = firstErrorPath(errs as Record<string, unknown>);
      if (path) setTimeout(() => form.setFocus(path as never), 0);
      toast.error(t('settings.invalidSummary', { fields: labels.map((l) => t(l)).join(', ') }));
    },
  );
  const announcementError = errors.announcement?.text?.['uz-Latn'];

  if (q.isLoading || !q.data)
    return (
      <>
        <PageHeader title={t('settings.title')} description={t('settings.subtitle')} />
        <Skeleton className="h-96 max-w-4xl rounded-xl" />
      </>
    );

  return (
    <form onSubmit={save} noValidate className="max-w-4xl pb-24">
      <PageHeader
        title={t('settings.title')}
        description={t('settings.subtitle')}
        actions={
          <>
            {/* 2FA'ni har bir admin o'zi yoqadi/o'chiradi — «Hisob xavfsizligi» sahifasida. */}
            <Button asChild variant="secondary">
              <Link href="/account">
                <ShieldCheck /> {t('accountSecurity.title')}
              </Link>
            </Button>
            <Button type="submit" disabled={!isDirty} loading={isSubmitting}>
              <Lock /> {t('settings.saveRequest')}
            </Button>
          </>
        }
      />
      <Callout tone="info" icon={<ShieldCheck />} className="mb-5">
        {selfApprove ? (
          <>
            {t('settings.selfApprove')}{' '}
            <Link href="/security/approvals" className="font-medium underline">
              {t('nav.approvals')}
            </Link>
          </>
        ) : (
          t('settings.fourEyes')
        )}
      </Callout>
      <Tabs value={tab} onValueChange={(v) => setTab(v as SettingsTab)}>
        <TabsList className="max-w-full overflow-x-auto">
          <TabsTrigger value="playback">{t('settings.tabPlayback')}</TabsTrigger>
          <TabsTrigger value="sms">{t('settings.tabSms')}</TabsTrigger>
          <TabsTrigger value="locales">{t('settings.tabLocales')}</TabsTrigger>
          <TabsTrigger value="access">{t('settings.guestAccess.tab')}</TabsTrigger>
          <TabsTrigger value="app">{t('settings.tabApp')}</TabsTrigger>
          <TabsTrigger value="money">{t('settings.tabMoney')}</TabsTrigger>
          <TabsTrigger value="oqim">{t('xOqim.tab')}</TabsTrigger>
        </TabsList>
        <TabsContent value="playback">
          <Card>
            <ul className="divide-y divide-line">
              {(
                [
                  [
                    'skipLimitPerHour',
                    t('settings.skipLimit'),
                    t('settings.skipLimitHint'),
                    0,
                    100,
                  ],
                  [
                    'welcomeTrialDays',
                    t('settings.welcomeTrial'),
                    t('settings.welcomeTrialHint'),
                    0,
                    365,
                  ],
                  [
                    'adFrequencyEveryNTracks',
                    t('settings.adFrequency'),
                    t('settings.adFrequencyHint'),
                    1,
                    50,
                  ],
                  [
                    'videoAdEveryNViews',
                    t('settings.videoAdFrequency'),
                    t('settings.videoAdFrequencyHint'),
                    0,
                    100,
                  ],
                  [
                    'videoAdSkippableAfterSec',
                    t('settings.videoAdSkip'),
                    t('settings.videoAdSkipHint'),
                    0,
                    60,
                  ],
                  ['minPlaySeconds', t('settings.minPlay'), t('settings.minPlayHint'), 5, 120],
                ] as const
              ).map(([name, label, hint, min, max]) => (
                <li key={name} className="grid gap-3 p-5 sm:grid-cols-[1fr_160px] sm:items-center">
                  <div>
                    <label htmlFor={name} className="text-sm font-medium text-fg">
                      {label}
                    </label>
                    <p className="mt-0.5 text-xs text-fg-subtle">{hint}</p>
                  </div>
                  <div>
                    <Input
                      id={name}
                      type="number"
                      min={min}
                      max={max}
                      inputMode="numeric"
                      aria-invalid={!!errors[name]}
                      className="tabular"
                      {...form.register(name, num)}
                    />
                    {errors[name] && (
                      <p role="alert" className="mt-1 text-xs text-red-400">
                        {t('validation.invalid')} ({min}–{max})
                      </p>
                    )}
                  </div>
                </li>
              ))}
              <li className="grid gap-3 p-5 sm:grid-cols-[1fr_160px] sm:items-center">
                <div>
                  <label htmlFor="freeShuffleOnly" className="text-sm font-medium text-fg">
                    {t('settings.shuffleOnly')}
                  </label>
                  <p className="mt-0.5 text-xs text-fg-subtle">{t('settings.shuffleOnlyHint')}</p>
                </div>
                <div>
                  <Controller
                    control={form.control}
                    name="freeShuffleOnly"
                    render={({ field }) => (
                      <Switch
                        id="freeShuffleOnly"
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        aria-label={t('settings.shuffleOnly')}
                      />
                    )}
                  />
                </div>
              </li>
            </ul>
          </Card>
        </TabsContent>
        <TabsContent value="sms" className="flex flex-col gap-4">
          <Card>
            <CardHeader title={t('settings.smsOrder')} description={t('settings.smsOrderHint')} />
            <CardBody className="max-w-md">
              <Controller
                control={form.control}
                name="smsProvidersOrder"
                render={({ field }) => (
                  <div className="flex flex-col gap-2">
                    <SortableList
                      items={field.value}
                      getId={(p) => p}
                      onReorder={field.onChange}
                      handleLabel={t('home.drag')}
                      render={(p, i) => (
                        <div className="flex flex-1 items-center gap-3">
                          <span className="flex size-7 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-fg">
                            {i + 1}
                          </span>
                          <MessageSquareText className="size-4 text-fg-subtle" />
                          <span className="font-medium text-fg">{SMS_LABELS[p]}</span>
                          <Switch
                            className="ml-auto"
                            checked
                            disabled={field.value.length === 1}
                            onCheckedChange={() =>
                              field.onChange(field.value.filter((x) => x !== p))
                            }
                            aria-label={SMS_LABELS[p]}
                          />
                        </div>
                      )}
                    />
                    {SMS_PROVIDERS.filter((p) => !field.value.includes(p)).map((p) => (
                      <div
                        key={p}
                        className="flex min-h-11 items-center gap-3 rounded-lg border border-dashed border-line px-3 py-2"
                      >
                        <MessageSquareText className="size-4 text-fg-subtle" />
                        <span className="text-fg-muted">{SMS_LABELS[p]}</span>
                        <Switch
                          className="ml-auto"
                          checked={false}
                          onCheckedChange={() => field.onChange([...field.value, p])}
                          aria-label={SMS_LABELS[p]}
                        />
                      </div>
                    ))}
                    <p className="text-xs text-fg-subtle">
                      {t('settings.smsKeysHint')}{' '}
                      <Link href="/integrations" className="font-medium text-accent underline">
                        {t('nav.integrations')}
                      </Link>
                    </p>
                  </div>
                )}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t('xOps.tg.title')} />
            <ul className="divide-y divide-line">
              {(
                [
                  ['otpTelegramFirst', 'xOps.tg.otpFirst', 'xOps.tg.otpFirstHint'],
                  ['artistWeeklyReport', 'xOps.tg.weekly', 'xOps.tg.weeklyHint'],
                ] as const
              ).map(([name, label, hint]) => (
                <li key={name} className="flex items-center justify-between gap-4 p-5">
                  <div className="min-w-0">
                    <label htmlFor={name} className="text-sm font-medium text-fg">
                      {t(label)}
                    </label>
                    <p className="mt-0.5 text-xs text-fg-subtle">{t(hint)}</p>
                  </div>
                  <Controller
                    control={form.control}
                    name={name}
                    render={({ field }) => (
                      <Switch
                        id={name}
                        checked={field.value ?? true}
                        onCheckedChange={field.onChange}
                        aria-label={t(label)}
                      />
                    )}
                  />
                </li>
              ))}
            </ul>
          </Card>
        </TabsContent>
        <TabsContent value="locales">
          <Card>
            <CardBody className="grid gap-6 sm:grid-cols-2">
              <Controller
                control={form.control}
                name="supportedLocales"
                render={({ field }) => (
                  <fieldset>
                    <legend className="mb-2 text-sm font-medium text-fg">
                      {t('settings.locales')}
                    </legend>
                    <div className="flex flex-col gap-1">
                      {LOCALES.map((l) => (
                        <label
                          key={l}
                          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-white/[0.03]"
                        >
                          <Checkbox
                            checked={field.value.includes(l)}
                            onCheckedChange={(v) =>
                              field.onChange(
                                v ? [...field.value, l] : field.value.filter((x) => x !== l),
                              )
                            }
                          />
                          <span className="text-sm text-fg">{LOCALE_LABELS[l].name}</span>
                        </label>
                      ))}
                    </div>
                    {errors.supportedLocales && (
                      <p className="mt-1 text-xs text-red-400">{t('validation.required')}</p>
                    )}
                  </fieldset>
                )}
              />
              <Controller
                control={form.control}
                name="defaultLocale"
                render={({ field }) => (
                  <Field label={t('settings.defaultLocale')}>
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      options={LOCALES.map((l) => ({ value: l, label: LOCALE_LABELS[l].name }))}
                    />
                  </Field>
                )}
              />
            </CardBody>
          </Card>
        </TabsContent>
        <TabsContent value="access" className="flex flex-col gap-4">
          <GuestAccessCard
            value={{
              guestAccessWeb: form.watch('guestAccessWeb') ?? true,
              guestAccessMobile: form.watch('guestAccessMobile') ?? true,
            }}
            saved={{
              guestAccessWeb: q.data.guestAccessWeb ?? true,
              guestAccessMobile: q.data.guestAccessMobile ?? true,
            }}
            onChange={(field, next) =>
              form.setValue(field, next, { shouldDirty: true, shouldValidate: true })
            }
          />
          <Card>
            <CardHeader title={t('xOps.stepUp.title')} />
            <div className="flex items-center justify-between gap-4 p-5">
              <div className="min-w-0">
                <label htmlFor="adminStepUp" className="text-sm font-medium text-fg">
                  {t('xOps.stepUp.label')}
                </label>
                <p className="mt-0.5 text-xs text-fg-subtle">{t('xOps.stepUp.hint')}</p>
              </div>
              <Controller
                control={form.control}
                name="adminStepUp"
                render={({ field }) => (
                  <Switch
                    id="adminStepUp"
                    checked={field.value ?? false}
                    onCheckedChange={field.onChange}
                    aria-label={t('xOps.stepUp.label')}
                  />
                )}
              />
            </div>
          </Card>
        </TabsContent>
        <TabsContent value="app" className="flex flex-col gap-4">
          <AppPromoCard form={form} />
          <Card>
            <CardHeader
              title={t('settings.announcement')}
              description={t('settings.announcementHint')}
              action={
                <Controller
                  control={form.control}
                  name="announcement.enabled"
                  render={({ field }) => (
                    <Switch
                      checked={field.value}
                      onCheckedChange={(on) => {
                        field.onChange(on);
                        void form.trigger('announcement');
                      }}
                      aria-label={t('settings.announcement')}
                    />
                  )}
                />
              }
            />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              {LOCALES.map((l) => (
                <Field
                  key={l}
                  label={t('settings.announcementText', { locale: LOCALE_LABELS[l].name })}
                  optionalLabel={l === 'uz-Latn' ? undefined : t('common.optional')}
                  hint={l === 'uz-Latn' ? undefined : t('settings.announcementFallback')}
                  error={
                    l === 'uz-Latn' && announcementError
                      ? announcementError.message === ANNOUNCEMENT_TEXT_REQUIRED
                        ? t('settings.announcementRequired')
                        : t('validation.invalid')
                      : undefined
                  }
                >
                  <Input {...form.register(`announcement.text.${l}`)} maxLength={80} />
                </Field>
              ))}
              <Controller
                control={form.control}
                name="announcement.tone"
                render={({ field }) => (
                  <Field label={t('settings.tone')}>
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      options={[
                        { value: 'info', label: t('settings.toneInfo') },
                        { value: 'warning', label: t('settings.toneWarning') },
                      ]}
                    />
                  </Field>
                )}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title={t('health.maintenance')}
              description={t('health.maintenanceHint')}
              action={
                <Controller
                  control={form.control}
                  name="maintenanceMode"
                  render={({ field }) => (
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      aria-label={t('health.maintenance')}
                    />
                  )}
                />
              }
            />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <Field className="sm:col-span-2" label={t('settings.maintenanceMessage')}>
                <Textarea rows={2} maxLength={300} {...form.register('maintenanceMessage')} />
              </Field>
              <Field label={t('settings.minIos')}>
                <Input {...form.register('minAppVersion.ios')} placeholder="1.0.0" />
              </Field>
              <Field label={t('settings.minAndroid')}>
                <Input {...form.register('minAppVersion.android')} placeholder="1.0.0" />
              </Field>
              <label className="flex min-h-11 cursor-pointer items-start gap-3 sm:col-span-2">
                <Controller
                  control={form.control}
                  name="forceUpdate"
                  render={({ field }) => (
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      className="mt-0.5"
                    />
                  )}
                />
                <span>
                  <span className="block text-sm font-medium text-fg">
                    {t('flags.forceUpdate')}
                  </span>
                  <span className="block text-xs text-fg-subtle">{t('flags.forceUpdateHint')}</span>
                </span>
              </label>
            </CardBody>
          </Card>
        </TabsContent>
        <TabsContent value="money">
          <Card>
            <CardBody className="grid gap-5 sm:grid-cols-2">
              <Field
                label={t('settings.share')}
                hint={t('xShare.standardHint')}
                error={errors.platformSharePercent && t('validation.invalid')}
              >
                <Input
                  type="number"
                  min={0}
                  max={100}
                  {...form.register('platformSharePercent', num)}
                />
              </Field>
              <Field
                label={t('settings.minPayout')}
                error={errors.minPayoutUzs && t('validation.invalid')}
              >
                <Input type="number" min={0} step={1000} {...form.register('minPayoutUzs', num)} />
              </Field>
              <fieldset className="grid gap-3 sm:col-span-2">
                <legend className="text-sm font-medium text-fg">{t('xShare.fees')}</legend>
                <p className="text-xs text-fg-subtle">{t('xShare.feesHint')}</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {PAYMENT_FEE_PROVIDERS.map((p) => (
                    <Field
                      key={p}
                      label={t(`xShare.providers.${p}`)}
                      error={errors.paymentFeePercents?.[p] && t('validation.invalid')}
                    >
                      <Input
                        type="number"
                        min={0}
                        max={50}
                        step={0.01}
                        {...form.register(`paymentFeePercents.${p}`, num)}
                      />
                    </Field>
                  ))}
                </div>
              </fieldset>
              <Field label={t('xShare.tax')} hint={t('xShare.taxHint')}>
                <Controller
                  control={form.control}
                  name="revenueTaxMode"
                  render={({ field }) => (
                    <Select
                      value={field.value ?? 'none'}
                      onValueChange={field.onChange}
                      aria-label={t('xShare.tax')}
                      options={REVENUE_TAX_MODES.map((m) => ({
                        value: m,
                        label: t(`xShare.taxModes.${m}`),
                      }))}
                    />
                  )}
                />
              </Field>
              <Field
                label={t('xShare.taxPercent')}
                error={errors.revenueTaxPercent && t('validation.invalid')}
              >
                <Input
                  type="number"
                  min={0}
                  max={50}
                  step={0.01}
                  disabled={form.watch('revenueTaxMode') === 'none'}
                  {...form.register('revenueTaxPercent', num)}
                />
              </Field>
            </CardBody>
          </Card>
        </TabsContent>
        <TabsContent value="oqim">
          <OqimSettingsPanel canManageOps={can('ops.manage')} />
        </TabsContent>
      </Tabs>
      {isDirty && (
        <div
          className="fixed inset-x-0 bottom-0 z-20 border-t border-accent/30 bg-bg-overlay/95 backdrop-blur lg:left-[var(--sidebar-w,0px)]"
          role="region"
          aria-label={t('settings.unsaved')}
        >
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
            <span className="text-sm text-fg">{t('settings.unsaved')}</span>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => form.reset(q.data)}>
                {t('common.discard')}
              </Button>
              <Button type="submit" loading={isSubmitting}>
                <Lock /> {t('settings.saveRequest')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
