'use client';
import { ExternalLink } from 'lucide-react';
import { LOCALES } from '@zornavo/shared';
import { Badge, LOCALE_LABELS, PageHeader, Switch, formatDate } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useUpdateRow } from '@/lib/hooks';
import { ResourceTable } from '@/components/resource-table';

export default function BannersPage() {
  const { t, locale } = useT();
  const upd = useUpdateRow('banners');
  return (
    <>
      <PageHeader title={t('banners.title')} description={t('banners.subtitle')} />
      <ResourceTable
        resource="banners"
        label={t('banners.title')}
        searchText={(b) => Object.values(b.title).join(' ')}
        columns={[
          { id: 'title', header: t('cols.title'), primary: true, cell: (b) => (
            <div className="flex items-center gap-3">
              <span className="h-10 w-20 shrink-0 rounded-md bg-gradient-to-r from-amber-500/50 to-orange-600/30" aria-hidden />
              <span className="font-medium text-fg">{b.title[locale]}</span>
            </div>
          ) },
          { id: 'link', header: t('banners.link'), cell: (b) => <span className="inline-flex items-center gap-1 font-mono text-xs text-fg-muted"><ExternalLink className="size-3" /> {b.targetUrl}</span>, hideOnMobile: true },
          { id: 'locales', header: t('cols.locale'), cell: (b) => <span className="flex flex-wrap gap-1">{LOCALES.map((l) => <Badge key={l} tone={b.locales.includes(l) ? 'info' : 'neutral'} className={b.locales.includes(l) ? '' : 'opacity-40 line-through'}>{LOCALE_LABELS[l].short}</Badge>)}</span> },
          { id: 'when', header: t('cols.schedule'), sortValue: (b) => b.startsAt, cell: (b) => `${formatDate(b.startsAt, locale, { day: 'numeric', month: 'short' })} – ${b.endsAt ? formatDate(b.endsAt, locale, { day: 'numeric', month: 'short' }) : '∞'}` },
          { id: 'active', header: t('status.active'), cell: (b) => <Switch checked={b.active} aria-label={`${b.title[locale]}: ${t('status.active')}`} onCheckedChange={(v) => upd(b.id, { active: v }, { message: t('banners.saved'), undoLabel: t('common.undo'), before: { active: b.active } })} /> },
        ]}
      />
    </>
  );
}
