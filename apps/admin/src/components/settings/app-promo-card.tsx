'use client';
import { Controller, type UseFormReturn } from 'react-hook-form';
import type { z } from 'zod';
import type { platformSettingsSchema, PlatformSettings } from '@zornavo/shared';
import { Callout, Card, CardBody, CardHeader, Field, Input, Switch } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';

type Form = UseFormReturn<z.input<typeof platformSettingsSchema>, unknown, PlatformSettings>;

/** Saytdagi "Ilovani yuklab oling" taklifi (`app_promo`): do'kon havolalari, chiziq va oyna alohida yoqiladi. */
export function AppPromoCard({ form }: { form: Form }) {
  const { t } = useT();
  const errors = form.formState.errors.appPromo;
  const v = form.watch('appPromo');
  const num = { setValueAs: (x: string) => (x === '' ? NaN : Number(x)) };
  return (
    <Card>
      <CardHeader title={t('xAppPromo.title')} description={t('xAppPromo.intro')} />
      <CardBody className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('xAppPromo.android')}
          optionalLabel={t('common.optional')}
          error={errors?.androidUrl && t('xAppPromo.androidInvalid')}
        >
          <Input
            inputMode="url"
            placeholder="https://play.google.com/store/apps/details?id=…"
            {...form.register('appPromo.androidUrl')}
          />
        </Field>
        <Field
          label={t('xAppPromo.ios')}
          optionalLabel={t('common.optional')}
          error={errors?.iosUrl && t('xAppPromo.iosInvalid')}
        >
          <Input
            inputMode="url"
            placeholder="https://apps.apple.com/app/id…"
            {...form.register('appPromo.iosUrl')}
          />
        </Field>
        {(['strip', 'sheet'] as const).map((k) => (
          <label key={k} className="flex min-h-11 cursor-pointer items-start gap-3">
            <Controller
              control={form.control}
              name={`appPromo.${k}`}
              render={({ field }) => (
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  aria-label={t(`xAppPromo.${k}`)}
                  className="mt-0.5"
                />
              )}
            />
            <span>
              <span className="block text-sm font-medium text-fg">{t(`xAppPromo.${k}`)}</span>
              <span className="block text-xs text-fg-subtle">{t(`xAppPromo.${k}Hint`)}</span>
            </span>
          </label>
        ))}
        <Field label={t('xAppPromo.snooze')} error={errors?.snoozeDays && t('validation.invalid')}>
          <Input type="number" min={1} max={365} {...form.register('appPromo.snoozeDays', num)} />
        </Field>
        <Field
          label={t('xAppPromo.afterPlays')}
          error={errors?.sheetAfterPlays && t('validation.invalid')}
        >
          <Input
            type="number"
            min={1}
            max={50}
            {...form.register('appPromo.sheetAfterPlays', num)}
          />
        </Field>
        {!v?.iosUrl && !v?.androidUrl && (
          <Callout tone="info" className="sm:col-span-2">
            {t('xAppPromo.noLinks')}
          </Callout>
        )}
      </CardBody>
    </Card>
  );
}
