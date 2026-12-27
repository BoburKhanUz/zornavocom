'use client';
import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  FileSpreadsheet,
  PartyPopper,
  Play,
  XCircle,
} from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  FileDrop,
  PageHeader,
  Progress,
  Stepper,
  cn,
  downloadBlob,
  downloadCsv,
  formatBytes,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi, isMockMode } from '@/lib/api';
import { errorText } from '@/lib/api-ext/error-text';
import { ImportJobLookup, ImportJobStatus } from './job-status';
import {
  parseCsv,
  SAMPLE_CSV,
  validateImport,
  type ImportIssue,
  type ImportReport,
} from '@/lib/bulk-import';

export default function ImportPage() {
  const { t } = useT();
  const api = getApi();
  const [step, setStep] = useState(0);
  const [csv, setCsv] = useState<{ name: string; size: number; text: string } | null>(null);
  const [zip, setZip] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const issueText = (i: ImportIssue) => {
    const [code, row] = i.message.split(':');
    return t(`import.issues.${code as 'required'}`, { row: row ?? '' });
  };
  const validate = () => {
    if (!csv) return;
    setReport(validateImport(parseCsv(csv.text)));
    setStep(1);
  };
  const run = async () => {
    setStep(2);
    const n = (report?.ok ?? 0) + (report?.warnings ?? 0);
    for (let i = 1; i <= 20; i++) {
      await new Promise((r) => setTimeout(r, 90));
      setProgress(i / 20);
    }
    // API CSV'ni qayta tekshiradi (ISRC, artist, janr) va qoralama treklar yaratadi
    try {
      const r = (await api.action('catalog.import', {
        target: csv?.name,
        rows: n,
        csv: csv?.text,
        dryRun: false,
      })) as { ok: true; jobId?: string };
      setJobId(r.jobId ?? (isMockMode() ? 'job_mock' : null));
      setDone(true);
    } catch (e) {
      toast.error(errorText(e, t));
      setStep(1);
    }
  };
  const reset = () => {
    setJobId(null);
    setStep(0);
    setCsv(null);
    setZip(null);
    setReport(null);
    setProgress(0);
    setDone(false);
  };
  const steps = [
    { id: 'files', label: t('import.step1') },
    { id: 'check', label: t('import.step2') },
    { id: 'run', label: t('import.step3') },
  ];
  const importable = (report?.ok ?? 0) + (report?.warnings ?? 0);

  return (
    <>
      <PageHeader
        title={t('import.title')}
        description={t('import.subtitle')}
        actions={
          <Button
            variant="secondary"
            onClick={() =>
              downloadBlob(
                'zornavo-import-template.csv',
                new Blob([SAMPLE_CSV], { type: 'text/csv' }),
              )
            }
          >
            <Download /> {t('import.template')}
          </Button>
        }
      />
      <Card className="mb-4">
        <CardBody>
          <Stepper
            steps={steps}
            current={step}
            completed={new Set(Array.from({ length: step }, (_, i) => i))}
          />
        </CardBody>
      </Card>
      {step === 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <FileSpreadsheet className="size-5 text-accent" /> {t('import.csv')}
                </span>
              }
              description={t('import.csvHint')}
            />
            <CardBody className="flex flex-col gap-3">
              <FileDrop
                kind="bulk_csv"
                onFiles={async ([f]) =>
                  f && setCsv({ name: f.name, size: f.size, text: await f.text() })
                }
              />
              {csv && (
                <p className="flex items-center gap-2 text-sm text-fg">
                  <CheckCircle2 className="size-4 text-emerald-400" /> {csv.name} ·{' '}
                  {formatBytes(csv.size)}
                </p>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() =>
                  setCsv({ name: 'namuna.csv', size: SAMPLE_CSV.length, text: SAMPLE_CSV })
                }
              >
                <Play /> {t('import.loadSample')}
              </Button>
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <FileArchive className="size-5 text-accent" /> {t('import.zip')}
                </span>
              }
              description={t('import.zipHint')}
            />
            <CardBody className="flex flex-col gap-3">
              <FileDrop kind="bulk_zip" onFiles={([f]) => f && setZip(f)} />
              {zip && (
                <p className="flex items-center gap-2 text-sm text-fg">
                  <CheckCircle2 className="size-4 text-emerald-400" /> {zip.name} ·{' '}
                  {formatBytes(zip.size)}
                </p>
              )}
            </CardBody>
          </Card>
          <div className="flex justify-end lg:col-span-2">
            <Button size="lg" disabled={!csv} onClick={validate}>
              {t('import.validate')}
            </Button>
          </div>
        </div>
      )}
      {step === 1 && report && (
        <div className="flex flex-col gap-4">
          {report.missingColumns.length > 0 && (
            <Callout tone="danger">
              {t('import.missingColumns', { cols: report.missingColumns.join(', ') })}
            </Callout>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                [t('import.rows'), report.total, 'text-fg', null],
                [t('import.ok'), report.ok, 'text-emerald-300', CheckCircle2],
                [t('import.warnings'), report.warnings, 'text-amber-300', AlertTriangle],
                [t('import.errors'), report.errors, 'text-red-300', XCircle],
              ] as const
            ).map(([l, v, c, Icon]) => (
              <Card key={l}>
                <CardBody>
                  <p className="flex items-center gap-1.5 text-sm text-fg-muted">
                    {Icon && <Icon className={cn('size-4', c)} />} {l}
                  </p>
                  <p className={cn('mt-1 text-3xl font-bold tabular', c)}>{v}</p>
                </CardBody>
              </Card>
            ))}
          </div>
          <Card>
            <CardHeader
              title={t('import.report')}
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    downloadCsv('import-report.csv', [
                      ['row', 'field', 'level', 'message'],
                      ...report.issues.map((i) => [i.row, i.field, i.level, issueText(i)]),
                    ])
                  }
                >
                  <Download /> {t('import.downloadReport')}
                </Button>
              }
            />
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-bg-raised text-left text-xs uppercase tracking-wide text-fg-subtle">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">{t('import.row')}</th>
                    <th className="px-3 py-2.5 font-medium">{t('import.field')}</th>
                    <th className="px-3 py-2.5 font-medium">{t('cols.status')}</th>
                    <th className="px-3 py-2.5 font-medium">{t('import.message')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {report.issues.map((i, k) => (
                    <tr key={k}>
                      <td className="px-5 py-2 tabular text-fg-muted">{i.row}</td>
                      <td className="px-3 py-2 font-mono text-xs text-fg">{i.field}</td>
                      <td className="px-3 py-2">
                        <Badge tone={i.level === 'error' ? 'danger' : 'warning'} dot>
                          {i.level === 'error' ? t('import.errors') : t('import.warnings')}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-fg-muted">{issueText(i)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <div className="flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center">
            <Button variant="ghost" onClick={() => setStep(0)}>
              {t('common.back')}
            </Button>
            <div className="flex flex-col items-end gap-1">
              <Button
                size="lg"
                disabled={!importable || report.missingColumns.length > 0}
                onClick={() => void run()}
              >
                {t('import.start', { count: importable })}
              </Button>
              {report.errors > 0 && (
                <span className="text-xs text-fg-subtle">{t('import.skipErrors')}</span>
              )}
            </div>
          </div>
        </div>
      )}
      {step === 2 && (
        <Card className="mx-auto max-w-xl">
          <CardBody className="flex flex-col items-center gap-4 py-10 text-center">
            {done ? (
              <PartyPopper className="size-10 text-accent" />
            ) : (
              <FileArchive className="size-10 animate-pulse text-fg-subtle" />
            )}
            <p className="text-lg font-semibold text-fg">
              {done ? t('import.done', { count: importable }) : t('import.importing')}
            </p>
            <Progress value={progress} className="w-full" label={t('import.importing')} />
            {done && <Button onClick={reset}>{t('import.again')}</Button>}
          </CardBody>
        </Card>
      )}
      {step === 2 && done && jobId && <ImportJobStatus jobId={jobId} />}
      {step === 0 && <ImportJobLookup />}
    </>
  );
}
