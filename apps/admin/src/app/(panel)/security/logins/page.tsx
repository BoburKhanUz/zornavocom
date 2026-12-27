'use client';
import { CheckCircle2, XCircle } from 'lucide-react';
import { Badge, PageHeader, formatDateTime } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { ResourceTable } from '@/components/resource-table';

export default function LoginsPage() {
  const { t, locale } = useT();
  return (
    <>
      <PageHeader title={t('logins.title')} description={t('logins.subtitle')} />
      <ResourceTable
        resource="logins"
        label={t('logins.title')}
        searchText={(l) => `${l.admin} ${l.ip} ${l.location}`}
        initialSort={{ id: 'at', dir: 'desc' }}
        pageSize={20}
        filters={[
          {
            id: 'result',
            label: t('cols.result'),
            options: [
              { value: 'success', label: t('logins.success') },
              { value: 'failed', label: t('logins.failedLogin') },
            ],
            predicate: (l, v) => l.result === v,
          },
        ]}
        columns={[
          {
            id: 'result',
            header: t('cols.result'),
            cell: (l) =>
              l.result === 'success' ? (
                <Badge tone="success">
                  <CheckCircle2 className="size-3" /> {t('logins.success')}
                </Badge>
              ) : (
                <Badge tone="danger">
                  <XCircle className="size-3" /> {t('logins.failedLogin')}
                </Badge>
              ),
          },
          {
            id: 'admin',
            header: t('cols.admin'),
            primary: true,
            sortValue: (l) => l.admin,
            cell: (l) => (
              <span className="flex flex-col">
                <span className="text-fg">{l.admin}</span>
                {l.reason && <span className="text-xs text-red-300">{l.reason}</span>}
              </span>
            ),
          },
          {
            id: 'ip',
            header: t('cols.ip'),
            cell: (l) => <span className="font-mono text-xs">{l.ip}</span>,
          },
          {
            id: 'loc',
            header: t('logins.location'),
            cell: (l) => (
              <span className={l.location.includes('Tor') ? 'font-medium text-amber-300' : ''}>
                {l.location}
              </span>
            ),
            hideOnMobile: true,
          },
          { id: 'dev', header: t('cols.device'), cell: (l) => l.device, hideOnMobile: true },
          {
            id: 'at',
            header: t('cols.date'),
            sortValue: (l) => l.at,
            cell: (l) => formatDateTime(l.at, locale),
          },
        ]}
      />
    </>
  );
}
