'use client';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { Badge, Button, PageHeader, downloadCsv, formatDateTime } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { ResourceTable } from '@/components/resource-table';

const tone = (a: string) => (a.includes('ban') || a.includes('reject') ? 'danger' : a.includes('impersonate') || a.includes('payout') || a.includes('settings') ? 'warning' : 'neutral');

export default function AuditPage() {
  const { t, locale } = useT();
  const q = useQuery({ queryKey: ['res', 'audit'], queryFn: () => getApi().list('audit') });
  const actions = [...new Set((q.data ?? []).map((a) => a.action))].sort();
  return (
    <>
      <PageHeader title={t('audit.title')} description={t('audit.subtitle')} actions={<Button variant="secondary" disabled={!q.data} onClick={() => downloadCsv(`zornavo-audit-${new Date().toISOString().slice(0, 10)}.csv`, [['at', 'actor', 'action', 'target', 'ip', 'details'], ...(q.data ?? []).map((a) => [a.at, a.actor, a.action, a.target, a.ip, a.details])])}><Download /> {t('audit.exportCsv')}</Button>} />
      <ResourceTable
        resource="audit"
        label={t('audit.title')}
        searchText={(a) => `${a.actor} ${a.action} ${a.target} ${a.ip} ${a.details}`}
        initialSort={{ id: 'at', dir: 'desc' }}
        pageSize={25}
        filters={[{ id: 'action', label: t('cols.action'), options: actions.map((a) => ({ value: a, label: a })), predicate: (a, v) => a.action === v }]}
        columns={[
          { id: 'at', header: t('cols.date'), sortValue: (a) => a.at, cell: (a) => <span className="whitespace-nowrap">{formatDateTime(a.at, locale)}</span> },
          { id: 'actor', header: t('cols.admin'), primary: true, sortValue: (a) => a.actor, cell: (a) => a.actor },
          { id: 'action', header: t('cols.action'), cell: (a) => <Badge tone={tone(a.action)} className="font-mono">{a.action}</Badge> },
          { id: 'target', header: t('cols.target'), cell: (a) => <span className="font-mono text-xs">{a.target}</span> },
          { id: 'ip', header: t('cols.ip'), cell: (a) => <span className="font-mono text-xs text-fg-subtle">{a.ip}</span>, hideOnMobile: true },
          { id: 'details', header: t('audit.details'), cell: (a) => (a.details !== '{}' ? <code className="rounded bg-white/[0.05] px-1.5 py-0.5 text-xs text-fg-muted">{a.details}</code> : null), hideOnMobile: true },
        ]}
      />
    </>
  );
}
