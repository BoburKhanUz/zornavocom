'use client';
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConical, KeyRound, Server, ShieldCheck } from 'lucide-react';
import { INTEGRATION_CATEGORIES, type IntegrationStatus } from '@zornavo/shared';
import {
  Button,
  Callout,
  Card,
  CardHeader,
  ErrorState,
  PageHeader,
  Skeleton,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorCode } from '@/lib/errors';
import { integrationsApi } from './_lib/api';
import { errorMessage, integrationKey, StatusChips } from './_lib/ui';
import { IntegrationSheet } from './_lib/sheet';

export default function IntegrationsPage() {
  const { t } = useT();
  const api = integrationsApi();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const q = useQuery({ queryKey: ['integrations'], queryFn: () => api.list() });
  const [openId, setOpenId] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);

  const groups = useMemo(() => {
    const list = q.data ?? [];
    return INTEGRATION_CATEGORIES.map((c) => ({
      category: c,
      items: list.filter((i) => i.category === c),
    })).filter((g) => g.items.length > 0);
  }, [q.data]);
  const editable = groups.filter((g) => g.items.some((i) => !i.readOnly));
  const server = (q.data ?? []).filter((i) => i.readOnly);
  const current = q.data?.find((i) => i.id === openId) ?? null;

  const runTest = async (i: IntegrationStatus) => {
    if (!(await stepUp('integrations.test'))) return;
    setTesting(i.id);
    try {
      const r = await api.test(i.id);
      const msg = t(`integrations.testCodes.${r.code}` as 'integrations.testCodes.OK');
      const description =
        [r.detail, r.latencyMs !== null ? `${r.latencyMs} ms` : null].filter(Boolean).join(' · ') ||
        undefined;
      if (r.ok) toast.success(msg, { description });
      else if (r.code === 'NOT_SUPPORTED') toast.info(msg);
      else toast.error(msg, { description });
      void qc.invalidateQueries({ queryKey: ['integrations'] });
      void qc.invalidateQueries({ queryKey: ['integration-history', i.id] });
    } catch (e) {
      toast.error(errorMessage(t, errorCode(e)));
    } finally {
      setTesting(null);
    }
  };

  return (
    <div className="pb-16">
      <PageHeader title={t('integrations.title')} description={t('integrations.subtitle')} />
      <Callout tone="accent" icon={<ShieldCheck />} className="mb-5 max-w-4xl">
        {t('integrations.vaultNote')}
      </Callout>

      {q.isLoading && (
        <div className="grid gap-4">
          {[0, 1, 2].map((k) => (
            <Skeleton key={k} className="h-40 rounded-xl" />
          ))}
        </div>
      )}
      {q.isError && <ErrorState onRetry={() => void q.refetch()} />}

      <div className="grid gap-5">
        {editable.map((g) => (
          <Card key={g.category} aria-labelledby={`cat-${g.category}`}>
            <CardHeader
              title={
                <span id={`cat-${g.category}`}>{t(`integrations.categories.${g.category}`)}</span>
              }
            />
            <ul className="divide-y divide-line">
              {g.items.map((i) => (
                <li
                  key={i.id}
                  className="flex flex-col gap-3 px-5 py-4 md:flex-row md:items-center"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-bg-hover text-accent"
                      aria-hidden="true"
                    >
                      <KeyRound className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium text-fg">
                        {t(
                          `integrations.names.${integrationKey(i.id)}` as 'integrations.names.sms_eskiz',
                        )}
                      </span>
                      <span className="block text-sm text-fg-subtle">
                        {t(
                          `integrations.descriptions.${integrationKey(i.id)}` as 'integrations.descriptions.sms_eskiz',
                        )}
                      </span>
                      <StatusChips integration={i} className="mt-2" />
                    </span>
                  </div>
                  <div className="flex shrink-0 gap-2 md:justify-end">
                    {i.test !== 'none' && (
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={testing === i.id}
                        disabled={!i.configured}
                        onClick={() => void runTest(i)}
                        aria-label={`${t('integrations.test')}: ${t(`integrations.names.${integrationKey(i.id)}` as 'integrations.names.sms_eskiz')}`}
                      >
                        <FlaskConical />{' '}
                        {testing === i.id ? t('integrations.testing') : t('integrations.test')}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      onClick={() => setOpenId(i.id)}
                      aria-label={`${t('integrations.edit')}: ${t(`integrations.names.${integrationKey(i.id)}` as 'integrations.names.sms_eskiz')}`}
                    >
                      {t('integrations.edit')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ))}

        {server.length > 0 && (
          <Card aria-labelledby="cat-server">
            <CardHeader
              title={
                <span id="cat-server" className="inline-flex items-center gap-2">
                  <Server className="size-4 text-fg-subtle" aria-hidden="true" />
                  {t('integrations.categories.infra')}
                </span>
              }
              description={t('integrations.serverNote')}
            />
            <ul className="divide-y divide-line">
              {server.map((i) => (
                <li
                  key={i.id}
                  className="flex flex-col gap-2 px-5 py-4 md:flex-row md:items-center"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-fg">
                      {t(
                        `integrations.names.${integrationKey(i.id)}` as 'integrations.names.sms_eskiz',
                      )}
                    </span>
                    <span className="block text-sm text-fg-subtle">
                      {t(
                        `integrations.descriptions.${integrationKey(i.id)}` as 'integrations.descriptions.sms_eskiz',
                      )}
                    </span>
                  </span>
                  <StatusChips integration={i} />
                  <Button variant="ghost" size="sm" onClick={() => setOpenId(i.id)}>
                    {t('integrations.view')}
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {current && (
        <IntegrationSheet
          integration={current}
          open={!!current}
          onOpenChange={(o) => !o && setOpenId(null)}
          onTest={() => void runTest(current)}
          testing={testing === current.id}
        />
      )}
    </div>
  );
}
