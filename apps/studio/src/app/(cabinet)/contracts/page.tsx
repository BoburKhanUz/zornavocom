'use client';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, FileSignature, FileText, ShieldCheck } from 'lucide-react';
import type { ContractDetail } from '@zornavo/shared';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  EmptyState,
  OtpInput,
  PageHeader,
  Skeleton,
  StatusBadge,
  formatDateTime,
  publicEnv,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage, getApi, MOCK_OTP } from '@/lib/api';
import { useSession } from '@/components/session';

function SignFlow({ contract }: { contract: ContractDetail }) {
  const { t } = useT();
  const { user } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const [read, setRead] = useState(false);
  const [agree, setAgree] = useState(false);
  const [stage, setStage] = useState<'read' | 'code'>('read');
  const [code, setCode] = useState('');
  const [err, setErr] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el && el.scrollHeight <= el.clientHeight + 4) setRead(true);
  }, []);
  const start = useMutation({
    mutationFn: () => api.startContractSign(contract.id),
    onSuccess: () => setStage('code'),
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const confirm = useMutation({
    mutationFn: (c: string) => api.confirmContractSign(contract.id, c),
    onSuccess: () => {
      toast.success(t('contracts.signedToast'));
      void qc.invalidateQueries({ queryKey: ['contracts'] });
    },
    onError: () => {
      setErr(true);
      setCode('');
    },
  });
  return (
    <Card className="overflow-hidden border-accent/30">
      <CardHeader
        title={contract.title}
        description={t('contracts.version', { v: contract.version })}
        action={<StatusBadge status="pending" />}
      />
      <CardBody className="flex flex-col gap-4">
        <div
          ref={box}
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) setRead(true);
          }}
          className="max-h-[420px] overflow-y-auto whitespace-pre-wrap rounded-lg border border-line bg-bg p-4 text-sm leading-relaxed text-fg-muted sm:p-5"
          aria-label={contract.title}
        >
          {contract.body}
        </div>
        {!read && <p className="text-xs text-fg-subtle">{t('contracts.scrollToRead')}</p>}
        {stage === 'read' ? (
          <>
            <label
              className={`flex items-start gap-3 rounded-lg border border-line p-3 ${read ? 'cursor-pointer' : 'opacity-50'}`}
            >
              <Checkbox
                checked={agree}
                disabled={!read}
                onCheckedChange={(v) => setAgree(v === true)}
                className="mt-0.5"
              />
              <span className="text-sm text-fg">{t('contracts.agree')}</span>
            </label>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-center gap-1.5 text-xs text-fg-subtle">
                <ShieldCheck className="size-4 shrink-0" /> {t('contracts.legalNote')}
              </p>
              <Button disabled={!agree} loading={start.isPending} onClick={() => start.mutate()}>
                <FileSignature /> {t('contracts.sendCode')}
              </Button>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-start gap-3 rounded-lg border border-line p-4">
            <p className="text-sm text-fg-muted">
              {t('contracts.codeSent', { phone: user.phone ?? '' })}
            </p>
            <OtpInput
              value={code}
              onChange={setCode}
              label={t('auth.code')}
              autoFocus
              invalid={err}
              onComplete={(c) => confirm.mutate(c)}
            />
            {err && (
              <p role="alert" className="text-sm text-red-400">
                {t('auth.invalidCode')}
              </p>
            )}
            {publicEnv.useMocks && (
              <p className="text-xs text-fg-subtle">
                {t('contracts.mockCode', { code: MOCK_OTP })}
              </p>
            )}
            <Button
              onClick={() => confirm.mutate(code)}
              disabled={code.length !== 6}
              loading={confirm.isPending}
            >
              {t('contracts.confirm')}
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

export default function ContractsPage() {
  const { t, locale } = useT();
  const api = getApi();
  const q = useQuery({ queryKey: ['contracts'], queryFn: () => api.contracts() });
  const pending = q.data?.filter((c) => c.status === 'pending') ?? [];
  const signed = q.data?.filter((c) => c.status !== 'pending') ?? [];
  return (
    <>
      <PageHeader title={t('contracts.title')} description={t('contracts.subtitle')} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <section aria-labelledby="pending-h">
          <h2 id="pending-h" className="mb-3 text-base font-semibold text-fg">
            {t('contracts.pending')}
          </h2>
          {q.isLoading ? (
            <Skeleton className="h-96 rounded-xl" />
          ) : pending.length ? (
            <div className="flex flex-col gap-4">
              {pending.map((c) => (
                <SignFlow key={c.id} contract={c} />
              ))}
            </div>
          ) : (
            <Card>
              <EmptyState
                icon={<CheckCircle2 />}
                title={t('contracts.noPending')}
                description={t('contracts.noPendingBody')}
              />
            </Card>
          )}
        </section>
        <section aria-labelledby="signed-h">
          <h2 id="signed-h" className="mb-3 text-base font-semibold text-fg">
            {t('contracts.signedList')}
          </h2>
          <Card>
            <ul className="divide-y divide-line">
              {q.isLoading && (
                <li className="p-4">
                  <Skeleton className="h-12" />
                </li>
              )}
              {signed.map((c) => (
                <li key={c.id} className="flex items-start gap-3 p-4">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/5 text-fg-subtle">
                    <FileText className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-fg">{c.title}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                      <span>{t('contracts.version', { v: c.version })}</span>
                      {c.status === 'superseded' ? (
                        <Badge>{t('contracts.superseded')}</Badge>
                      ) : (
                        <StatusBadge status="signed" />
                      )}
                    </p>
                    <p className="mt-1 text-xs text-fg-subtle">
                      {t('contracts.signedAt', { date: formatDateTime(c.signedAt, locale) })}
                    </p>
                    {c.textHash && (
                      <p className="mt-0.5 truncate font-mono text-[11px] text-fg-subtle">
                        {t('contracts.hash')}: {c.textHash}
                      </p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('contracts.downloadPdf')}
                    onClick={async () => {
                      const url = await api.contractPdfUrl(c.id).catch(() => null);
                      if (url) window.open(url, '_blank', 'noopener,noreferrer');
                      else toast.info(t('contracts.pdfStub'));
                    }}
                  >
                    <Download />
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
          <Callout tone="info" className="mt-4">
            {t('contracts.legalNote')}
          </Callout>
        </section>
      </div>
    </>
  );
}
