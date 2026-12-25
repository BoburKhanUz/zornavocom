'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Search } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  DataTable,
  DateInput,
  Field,
  Input,
  PageHeader,
  formatDateTime,
  toast,
  useDebounced,
  useStepUp,
  zonedDayEndIso,
  zonedDayStartIso,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { opsApi, type AuditQuery } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';

const tone = (a: string) =>
  a.includes('ban') || a.includes('reject')
    ? 'danger'
    : a.includes('impersonate') || a.includes('payout') || a.includes('settings')
      ? 'warning'
      : 'neutral';

/** Audit jurnali: serverda qidiruv (matn, amal prefiksi, sana oralig'i) va CSV eksport (step-up talab qilinadi). */
export default function AuditPage() {
  const { t, locale } = useT();
  const stepUp = useStepUp();
  const [text, setText] = useState('');
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const dq = useDebounced(text.trim(), 300);
  const da = useDebounced(action.trim(), 300);
  const query: AuditQuery = {
    q: dq || undefined,
    action: da || undefined,
    from: zonedDayStartIso(from),
    to: zonedDayEndIso(to),
    limit: 500,
  };
  const q = useQuery({ queryKey: ['audit', query], queryFn: () => opsApi().audit(query) });
  const exportCsv = async () => {
    if (!(await stepUp('audit.export'))) return;
    try {
      await opsApi().downloadAuditCsv(query);
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  return (
    <>
      <PageHeader
        title={t('audit.title')}
        description={t('audit.subtitle')}
        actions={
          <Button variant="secondary" disabled={!q.data?.length} onClick={() => void exportCsv()}>
            <Download /> {t('audit.exportCsv')}
          </Button>
        }
      />
      <Card className="mb-4">
        <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={t('common.search')}>
            <Input
              value={text}
              maxLength={100}
              placeholder={t('xSecurity.auditSearchHint')}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
          <Field label={t('cols.action')}>
            <Input
              className="font-mono"
              value={action}
              maxLength={100}
              placeholder="royalty."
              onChange={(e) => setAction(e.target.value)}
            />
          </Field>
          <Field label={t('xSecurity.from')}>
            <DateInput value={from} max={to || undefined} onChange={setFrom} />
          </Field>
          <Field label={t('xSecurity.to')}>
            <DateInput value={to} min={from || undefined} onChange={setTo} />
          </Field>
        </CardBody>
      </Card>
      <DataTable
        label={t('audit.title')}
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        getRowId={(a) => a.id}
        initialSort={{ id: 'at', dir: 'desc' }}
        pageSize={25}
        empty={
          <span className="inline-flex items-center gap-2 text-fg-subtle">
            <Search className="size-4" /> {t('common.noResults')}
          </span>
        }
        columns={[
          {
            id: 'at',
            header: t('cols.date'),
            sortValue: (a) => a.at,
            cell: (a) => <span className="whitespace-nowrap">{formatDateTime(a.at, locale)}</span>,
          },
          {
            id: 'actor',
            header: t('cols.admin'),
            primary: true,
            sortValue: (a) => a.actor,
            cell: (a) => a.actor,
          },
          {
            id: 'action',
            header: t('cols.action'),
            cell: (a) => (
              <Badge tone={tone(a.action)} className="max-w-full font-mono">
                <span className="truncate">{a.action}</span>
              </Badge>
            ),
          },
          {
            id: 'target',
            header: t('cols.target'),
            cell: (a) => <span className="break-all font-mono text-xs">{a.target}</span>,
          },
          {
            id: 'ip',
            header: t('cols.ip'),
            cell: (a) => <span className="font-mono text-xs text-fg-subtle">{a.ip}</span>,
            hideOnMobile: true,
          },
          {
            id: 'details',
            header: t('audit.details'),
            cell: (a) =>
              a.details !== '{}' ? (
                <code
                  className="block max-w-md truncate rounded bg-white/[0.05] px-1.5 py-0.5 text-xs text-fg-muted"
                  title={a.details}
                >
                  {a.details}
                </code>
              ) : null,
            hideOnMobile: true,
          },
        ]}
      />
    </>
  );
}
