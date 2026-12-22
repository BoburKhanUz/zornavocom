'use client';
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ipAllowlistEntrySchema } from '@zornavo/shared';
import { Button, Callout, Card, CardBody, CardHeader, Field, Input, PageHeader, Skeleton, toast, useStepUp } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useResource } from '@/lib/hooks';
import { useSession } from '@/components/session';

export default function IpPage() {
  const { t } = useT();
  const { can } = useSession();
  const api = getApi();
  const stepUp = useStepUp();
  const q = useResource('ipAllowlist');
  const [cidr, setCidr] = useState('');
  const [label, setLabel] = useState('');
  const parsed = ipAllowlistEntrySchema.safeParse({ cidr, label });
  const editable = can('security.manage');
  const request = async (summary: string, payload: Record<string, unknown>, msg: string) => {
    if (!(await stepUp('ip.update'))) return;
    await api.requestApproval('ip_allowlist.update', summary, payload);
    toast.success(msg, { description: t('settings.fourEyes') });
  };
  return (
    <>
      <PageHeader title={t('ip.title')} description={t('ip.subtitle')} />
      <Callout tone="info" className="mb-4">{t('ip.currentIp', { ip: '213.230.80.17' })}</Callout>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <ul className="divide-y divide-line">
            {q.isLoading && <li className="p-4"><Skeleton className="h-24" /></li>}
            {q.data?.map((e) => (
              <li key={e.cidr} className="flex items-center gap-3 px-5 py-3">
                <span className="min-w-0 flex-1"><span className="block font-mono text-sm text-fg">{e.cidr}</span><span className="block text-xs text-fg-subtle">{e.label}</span></span>
                {editable && <Button size="icon-sm" variant="danger-ghost" aria-label={`${t('common.remove')}: ${e.cidr}`} onClick={() => void request(`− ${e.cidr} (${e.label})`, { remove: e.cidr }, t('ip.removed'))}><Trash2 /></Button>}
              </li>
            ))}
          </ul>
        </Card>
        {editable && (
          <Card className="self-start">
            <CardHeader title={t('ip.add')} />
            <CardBody className="flex flex-col gap-4">
              <Field label={t('ip.cidr')} hint={t('ip.cidrHint')} error={cidr && !ipAllowlistEntrySchema.shape.cidr.safeParse(cidr).success ? t('ip.invalid') : undefined}><Input className="font-mono" value={cidr} onChange={(e) => setCidr(e.target.value.trim())} placeholder="213.230.64.0/24" /></Field>
              <Field label={t('ip.label')}><Input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} /></Field>
              <Button disabled={!parsed.success} onClick={() => void request(`+ ${cidr} (${label})`, { add: { cidr, label } }, t('ip.added')).then(() => { setCidr(''); setLabel(''); })}><Plus /> {t('ip.add')}</Button>
            </CardBody>
          </Card>
        )}
      </div>
    </>
  );
}
