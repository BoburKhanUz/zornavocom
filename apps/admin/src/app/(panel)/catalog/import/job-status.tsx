'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Skeleton,
  StatusBadge,
  formatNumber,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { isMockMode } from '@/lib/api';
import { gapsApi } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FINAL = new Set(['completed', 'failed', 'cancelled']);

/** Import vazifasi holati (GET /admin/catalog/import/:id): tugaguncha har 3 soniyada yangilanadi. */
export function ImportJobStatus({ jobId }: { jobId: string }) {
  const { t, locale } = useT();
  const q = useQuery({
    queryKey: ['import-job', jobId],
    queryFn: () => gapsApi().importJob(jobId),
    refetchInterval: (query) =>
      query.state.data && FINAL.has(query.state.data.status) ? false : 3000,
  });
  const r = q.data;
  return (
    <Card className="mx-auto mt-4 max-w-xl">
      <CardHeader
        title={t('xGaps.import.jobTitle')}
        description={<span className="font-mono text-xs">{jobId}</span>}
        action={
          r && (
            <StatusBadge
              status={
                r.status === 'completed'
                  ? 'approved'
                  : r.status === 'failed'
                    ? 'rejected'
                    : 'pending'
              }
            />
          )
        }
      />
      <CardBody>
        {q.isError ? (
          <p className="text-sm text-red-300">{errorText(q.error, t)}</p>
        ) : !r ? (
          <Skeleton className="h-16" />
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-xs text-fg-subtle">{t('import.rows')}</dt>
                <dd className="tabular text-fg">{formatNumber(r.totalRows, locale)}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-subtle">{t('import.ok')}</dt>
                <dd className="tabular text-emerald-300">{formatNumber(r.validRows, locale)}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-subtle">{t('import.errors')}</dt>
                <dd className="tabular text-red-300">{formatNumber(r.failedRows, locale)}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-subtle">{t('xGaps.import.created')}</dt>
                <dd className="tabular text-fg">{formatNumber(r.createdTracks, locale)}</dd>
              </div>
            </dl>
            {r.rows.some((x) => x.errors.length) && (
              <ul className="mt-4 max-h-48 divide-y divide-line overflow-y-auto rounded-lg border border-line text-sm">
                {r.rows
                  .filter((x) => x.errors.length)
                  .map((x) => (
                    <li key={x.row} className="flex gap-3 px-3 py-2">
                      <span className="tabular text-fg-subtle">#{x.row}</span>
                      <span className="font-mono text-xs text-red-300">{x.errors.join(', ')}</span>
                    </li>
                  ))}
              </ul>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}

/** Avvalgi import holatini ID bo'yicha ko'rish. */
export function ImportJobLookup() {
  const { t } = useT();
  const [text, setText] = useState('');
  const [id, setId] = useState<string | null>(null);
  const ok = UUID.test(text.trim()) || (isMockMode() && text.trim().length > 2);
  return (
    <>
      <Card className="mt-4">
        <CardHeader
          title={t('xGaps.import.lookupTitle')}
          description={t('xGaps.import.lookupHint')}
        />
        <CardBody>
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (ok) setId(text.trim());
            }}
          >
            <Field className="flex-1" label={t('xGaps.import.jobId')}>
              <Input
                value={text}
                className="font-mono"
                placeholder="01936f2e-…"
                onChange={(e) => setText(e.target.value)}
              />
            </Field>
            <Button type="submit" variant="secondary" disabled={!ok}>
              <Search /> {t('xGaps.import.check')}
            </Button>
          </form>
        </CardBody>
      </Card>
      {id && <ImportJobStatus key={id} jobId={id} />}
    </>
  );
}
