'use client';
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ipAllowlistEntrySchema } from '@zornavo/shared';
import { useQuery } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Skeleton,
  Switch,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useInvalidate, useResource } from '@/lib/hooks';
import { opsApi } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';

export default function IpPage() {
  const { t } = useT();
  const { can } = useSession();
  const stepUp = useStepUp();
  const invalidate = useInvalidate();
  const q = useResource('ipAllowlist');
  const status = useQuery({ queryKey: ['ip-status'], queryFn: () => opsApi().ipStatus() });
  const [cidr, setCidr] = useState('');
  const [label, setLabel] = useState('');
  const parsed = ipAllowlistEntrySchema.safeParse({ cidr, label });
  const editable = can('security.manage');
  /** Har bir o'zgarish to'rt ko'z orqali; API o'zingizni bloklab qo'yadigan o'zgarishni rad etadi (LOCKOUT_PREVENTED). */
  const request = async (fn: () => Promise<unknown>, msg: string) => {
    if (!(await stepUp('ip.update'))) return false;
    try {
      await fn();
      toast.success(msg, { description: t('settings.fourEyes') });
      await invalidate('approvals');
      return true;
    } catch (e) {
      toast.error(errorText(e, t));
      return false;
    }
  };
  const st = status.data;
  return (
    <>
      <PageHeader title={t('ip.title')} description={t('ip.subtitle')} />
      {st && (
        <Card className="mb-4">
          <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 font-medium text-fg">
                {t('xSecurity.enforcement')}{' '}
                <Badge tone={st.enforced ? 'success' : 'neutral'}>
                  {st.enforced ? t('xSecurity.enforced') : t('xSecurity.notEnforced')}
                </Badge>
              </p>
              <p className="mt-1 text-sm text-fg-muted">
                {t('ip.currentIp', { ip: st.yourIp ?? '—' })} ·{' '}
                {st.yourIpAllowed ? t('xSecurity.ipAllowed') : t('xSecurity.ipNotAllowed')}
              </p>
              <p className="mt-1 text-xs text-fg-subtle">{t('xSecurity.breakGlass')}</p>
            </div>
            {editable && (
              <Switch
                checked={st.enabled}
                aria-label={t('xSecurity.enforcement')}
                disabled={!st.entries && !st.enabled}
                onCheckedChange={(v) =>
                  void request(() => opsApi().requestEnforcement(v), t('xOps.approvalSent'))
                }
              />
            )}
          </CardBody>
        </Card>
      )}
      {st && !st.yourIpAllowed && st.entries > 0 && (
        <Callout tone="warning" className="mb-4">
          {t('xSecurity.addYourIp', { ip: st.yourIp ?? '—' })}
        </Callout>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <ul className="divide-y divide-line">
            {q.isLoading && (
              <li className="p-4">
                <Skeleton className="h-24" />
              </li>
            )}
            {q.data && !q.data.length && (
              <li className="px-5 py-8 text-center text-sm text-fg-subtle">
                {t('common.noResults')}
              </li>
            )}
            {q.data?.map((e) => (
              <li key={e.cidr} className="flex items-center gap-3 px-5 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-mono text-sm text-fg">{e.cidr}</span>
                  <span className="block text-xs text-fg-subtle">{e.label}</span>
                </span>
                {editable && (
                  <Button
                    size="icon-sm"
                    variant="danger-ghost"
                    aria-label={`${t('common.remove')}: ${e.cidr}`}
                    onClick={() =>
                      void request(
                        () => opsApi().requestIpChange('remove', e.cidr, e.label),
                        t('ip.removed'),
                      )
                    }
                  >
                    <Trash2 />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
        {editable && (
          <Card className="self-start">
            <CardHeader title={t('ip.add')} />
            <CardBody className="flex flex-col gap-4">
              <Field
                label={t('ip.cidr')}
                hint={t('ip.cidrHint')}
                error={
                  cidr && !ipAllowlistEntrySchema.shape.cidr.safeParse(cidr).success
                    ? t('ip.invalid')
                    : undefined
                }
              >
                <Input
                  className="font-mono"
                  value={cidr}
                  onChange={(e) => setCidr(e.target.value.trim())}
                  placeholder="213.230.64.0/24"
                />
              </Field>
              <Field label={t('ip.label')}>
                <Input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} />
              </Field>
              <Button
                disabled={!parsed.success}
                onClick={() =>
                  void request(
                    () => opsApi().requestIpChange('add', cidr, label),
                    t('ip.added'),
                  ).then((ok) => {
                    if (ok) {
                      setCidr('');
                      setLabel('');
                    }
                  })
                }
              >
                <Plus /> {t('ip.add')}
              </Button>
            </CardBody>
          </Card>
        )}
      </div>
    </>
  );
}
