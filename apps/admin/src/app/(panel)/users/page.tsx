'use client';
import { useRouter } from 'next/navigation';
import {
  Badge,
  PageHeader,
  StatusBadge,
  formatDate,
  formatNumber,
  formatRelative,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { ResourceTable } from '@/components/resource-table';
import { REGIONS } from '@/lib/mock-data';

export default function UsersPage() {
  const { t, locale } = useT();
  const router = useRouter();
  return (
    <>
      <PageHeader title={t('users.title')} description={t('users.subtitle')} />
      <ResourceTable
        resource="users"
        label={t('users.title')}
        searchPlaceholder={t('users.searchPlaceholder')}
        searchText={(u) => `${u.name} ${u.phone} ${u.email ?? ''} ${u.id}`}
        onRowClick={(u) => router.push(`/users/${u.id}`)}
        initialSort={{ id: 'seen', dir: 'desc' }}
        pageSize={20}
        filters={[
          {
            id: 'status',
            label: t('cols.status'),
            options: ['active', 'blocked'].map((s) => ({
              value: s,
              label: t(`status.${s as 'active'}`),
            })),
            predicate: (u, v) => u.status === v,
          },
          {
            id: 'plan',
            label: t('cols.plan'),
            options: ['free', 'individual', 'duo', 'family', 'student'].map((p) => ({
              value: p,
              label: t(`plans.names.${p as 'duo'}`),
            })),
            predicate: (u, v) => u.plan === v,
          },
          {
            id: 'region',
            label: t('cols.region'),
            options: REGIONS.map((r) => ({ value: r, label: r })),
            predicate: (u, v) => u.region === v,
          },
        ]}
        columns={[
          {
            id: 'name',
            header: t('cols.user'),
            primary: true,
            sortValue: (u) => u.name,
            cell: (u) => (
              <span className="flex flex-col">
                <span className="font-medium text-fg">{u.name}</span>
                <span className="text-xs text-fg-subtle">{u.phone}</span>
              </span>
            ),
          },
          {
            id: 'plan',
            header: t('cols.plan'),
            cell: (u) => (
              <Badge tone={u.plan === 'free' ? 'neutral' : 'accent'}>
                {t(`plans.names.${u.plan}`)}
              </Badge>
            ),
          },
          { id: 'region', header: t('cols.region'), cell: (u) => u.region, hideOnMobile: true },
          {
            id: 'streams',
            header: t('cols.streams'),
            align: 'right',
            sortValue: (u) => u.streams30d,
            cell: (u) => formatNumber(u.streams30d, locale),
            hideOnMobile: true,
          },
          {
            id: 'reg',
            header: t('cols.registered'),
            sortValue: (u) => u.registeredAt,
            cell: (u) => formatDate(u.registeredAt, locale),
            hideOnMobile: true,
          },
          {
            id: 'seen',
            header: t('cols.lastLogin'),
            sortValue: (u) => u.lastSeenAt,
            cell: (u) => formatRelative(u.lastSeenAt, locale),
          },
          {
            id: 'status',
            header: t('cols.status'),
            cell: (u) => <StatusBadge status={u.status} />,
          },
        ]}
      />
    </>
  );
}
