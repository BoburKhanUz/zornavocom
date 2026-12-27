'use client';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import {
  PRESALE_CHANNELS_ANDROID_APK,
  PRESALE_CHANNELS_ANDROID_PLAY,
  PRESALE_CHANNELS_IOS,
} from '@zornavo/shared';
import {
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Select,
  Skeleton,
  Switch,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT, type AdminKey } from '@/lib/i18n';
import {
  presaleAdminApi,
  presaleSettingChanges,
  presaleSettingsValid,
  type PresaleSettingField,
  type PresaleSettings,
} from '@/lib/api-ext/presale';
import { errorText } from '@/lib/api-ext/error-text';

type NumField = Exclude<
  PresaleSettingField,
  'enabled' | 'channelIos' | 'channelAndroidPlay' | 'channelAndroidApk'
>;
const GROUPS: { id: 'price' | 'money' | 'fraud'; fields: NumField[] }[] = [
  {
    id: 'price',
    fields: ['priceMin', 'priceDefault', 'priceMax', 'windowMin', 'windowMax', 'previewSeconds'],
  },
  {
    id: 'money',
    fields: [
      'commission',
      'storeFee',
      'payoutHold',
      'payoutHoldApple',
      'payoutHoldGoogle',
      'premiumDiscount',
      'payMoreMax',
      'autoRefundDelay',
    ],
  },
  { id: 'fraud', fields: ['velocity', 'velocityDevice', 'maxDevices'] },
];

/** "Erta tinglash" sozlamalari (`presale_*` kalitlari). Saqlash — step-up; sezgir kalitlar to'rt ko'z tasdig'iga. */
export function PresaleSettingsPanel() {
  const { t } = useT();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const q = useQuery({
    queryKey: ['presale', 'admin', 'settings'],
    queryFn: () => presaleAdminApi().settings(),
  });
  const [s, setS] = useState<PresaleSettings | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) setS(q.data);
  }, [q.data]);
  if (q.isLoading || !s || !q.data) return <Skeleton className="h-96 rounded-xl" />;
  const valid = presaleSettingsValid(s);
  const changes = presaleSettingChanges(q.data, s);
  const set = <K extends PresaleSettingField>(k: K, v: PresaleSettings[K]) =>
    setS((prev) => (prev ? { ...prev, [k]: v } : prev));

  const save = async () => {
    if (!valid || !changes.length) return;
    if (!(await stepUp('settings.update'))) return;
    setBusy(true);
    try {
      const r = await presaleAdminApi().saveSettings(changes);
      void qc.invalidateQueries({ queryKey: ['presale', 'admin', 'settings'] });
      void qc.invalidateQueries({ queryKey: ['res', 'approvals'] });
      toast.success(
        r.pending.length ? t('settings.sentForApproval') : t('xPresale.settings.saved'),
      );
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const channel = <K extends 'channelIos' | 'channelAndroidPlay' | 'channelAndroidApk'>(
    k: K,
    options: readonly PresaleSettings[K][],
  ) => (
    <Field label={t(`xPresale.settings.fields.${k}`)}>
      <Select
        value={s[k]}
        onValueChange={(v) => set(k, v as PresaleSettings[K])}
        options={options.map((o) => ({
          value: o,
          label: t(`xPresale.settings.channels.${o}` as AdminKey),
        }))}
      />
    </Field>
  );

  return (
    <Card>
      <CardHeader
        title={t('xPresale.settings.title')}
        description={t('xPresale.settings.hint')}
        action={
          <Button
            type="button"
            onClick={() => void save()}
            disabled={!valid || !changes.length}
            loading={busy}
          >
            <Lock /> {t('xPresale.settings.save')}
          </Button>
        }
      />
      <CardBody className="flex flex-col gap-6">
        <label className="flex items-center justify-between gap-3 rounded-lg border border-line p-3 text-sm">
          <span className="font-medium">{t('xPresale.settings.fields.enabled')}</span>
          <Switch
            checked={s.enabled}
            onCheckedChange={(v) => set('enabled', v)}
            aria-label={t('xPresale.settings.fields.enabled')}
          />
        </label>
        {!valid && <Callout tone="warning">{t('xPresale.settings.invalid')}</Callout>}
        {GROUPS.map((g) => (
          <section key={g.id}>
            <h3 className="mb-3 text-sm font-semibold text-fg">
              {t(`xPresale.settings.groups.${g.id}`)}
            </h3>
            {g.id === 'money' && (
              <p className="mb-3 text-xs text-fg-subtle">{t('xPresale.settings.holdHint')}</p>
            )}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {g.fields.map((f) => (
                <Field key={f} label={t(`xPresale.settings.fields.${f}`)}>
                  <Input
                    inputMode="decimal"
                    value={String(s[f])}
                    onChange={(e) => set(f, Number(e.target.value.replace(/[^\d.]/g, '')) || 0)}
                  />
                </Field>
              ))}
            </div>
          </section>
        ))}
        <section>
          <h3 className="mb-1 text-sm font-semibold text-fg">
            {t('xPresale.settings.groups.channels')}
          </h3>
          <p className="mb-3 text-xs text-fg-subtle">{t('xPresale.settings.channelsHint')}</p>
          <div className="grid gap-4 sm:grid-cols-3">
            {channel('channelIos', PRESALE_CHANNELS_IOS)}
            {channel('channelAndroidPlay', PRESALE_CHANNELS_ANDROID_PLAY)}
            {channel('channelAndroidApk', PRESALE_CHANNELS_ANDROID_APK)}
          </div>
        </section>
      </CardBody>
    </Card>
  );
}
