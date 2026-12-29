'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileAudio,
  FileSpreadsheet,
  FolderOpen,
  ImageIcon,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { COVER_MIN_SIZE, RELEASE_LANGUAGES } from '@zornavo/shared';
import {
  ApiRequestError,
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  Field,
  FileDrop,
  PageHeader,
  Progress,
  Select,
  Stepper,
  cn,
  downloadBlob,
  downloadCsv,
  formatBytes,
  readImageSize,
  toast,
  validateFile,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useSession } from '@/components/session';
import { errorText } from '@/lib/api-ext/error-text';
import { releaseTypeFor, releaseUploadApi } from '@/lib/api-ext/release-upload';
import {
  FileIndex,
  addFiles,
  importRows,
  importableReleases,
  isExplicit,
  mergeServerReport,
  parseCsv,
  resolveFiles,
  SAMPLE_CSV,
  toServerCsv,
  validateImport,
  withCoverIssues,
  type FileMap,
  type ImportIssue,
  type ImportRelease,
  type ImportReport,
} from '@/lib/bulk-import';
import { folderCsv, rowsFromFolder, type FolderLayout } from '@/lib/folder-csv';

type Lang = (typeof RELEASE_LANGUAGES)[number];
interface Job extends ImportRelease {
  genreId: string;
  state: 'waiting' | 'uploading' | 'sent' | 'failed';
  progress: number;
  error?: string;
}
type Files = FileMap;
/** Bitta reliz ichida bir vaqtda yuklanadigan audio soni. */
const PARALLEL = 2;
/** Bir vaqtda yuklanadigan relizlar soni (singllar ko'p arxiv ketma-ket kutib turmasligi uchun). */
const RELEASES_PARALLEL = 2;
/** Tarmoq uzilganda fayl shu kutishlardan keyin yana uriniladi (ms). */
const RETRY_DELAYS = [2_000, 8_000];

/** Tanlangan papkadan CSV tuzish: tuzilish, janr va til tanlanadi, natija jadval o'rniga qo'yiladi. */
function FolderTable({
  audio,
  covers,
  onCsv,
}: {
  audio: Files;
  covers: Files;
  onCsv: (text: string) => void;
}) {
  const { t, locale } = useT();
  const genres = useQuery({ queryKey: ['res', 'genres'], queryFn: () => getApi().list('genres') });
  const [layout, setLayout] = useState<FolderLayout>('albums');
  const [genre, setGenre] = useState('');
  const [language, setLanguage] = useState<Lang>('uz');
  const rows = useMemo(() => rowsFromFolder(audio, covers, layout), [audio, covers, layout]);
  const count = (v: string[]) => new Set(v.map((x) => x.toLowerCase())).size;
  const noCover = rows.filter((r) => !r.cover).length;
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <div>
        <p className="font-semibold text-fg">{t('xTable.title')}</p>
        <p className="mt-1 text-sm text-fg-muted">{t('xTable.hint')}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('xTable.layout')}>
          <Select
            value={layout}
            onValueChange={(v) => setLayout(v as FolderLayout)}
            aria-label={t('xTable.layout')}
            options={(['albums', 'singles'] as const).map((v) => ({
              value: v,
              label: t(`xTable.layouts.${v}`),
            }))}
          />
        </Field>
        <Field label={t('xUpload.genre')}>
          <Select
            value={genre}
            onValueChange={setGenre}
            aria-label={t('xUpload.genre')}
            placeholder={t('xTable.choose')}
            options={(genres.data ?? [])
              .filter((g) => g.active)
              .map((g) => g.names[locale] || g.names['uz-Latn'])
              .map((name) => ({ value: name, label: name }))}
          />
        </Field>
        <Field label={t('xUpload.language')}>
          <Select
            value={language}
            onValueChange={(v) => setLanguage(v as Lang)}
            aria-label={t('xUpload.language')}
            options={RELEASE_LANGUAGES.map((v) => ({ value: v, label: t(`xUpload.langs.${v}`) }))}
          />
        </Field>
      </div>
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-sm">
          <thead className="bg-bg-raised text-left text-xs uppercase tracking-wide text-fg-subtle">
            <tr>
              {(['artist', 'release', 'track'] as const).map((c) => (
                <th key={c} className="px-4 py-2 font-medium">
                  {t(`xTable.cols.${c}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.slice(0, 5).map((r) => (
              <tr key={r.audio}>
                {[r.artist, r.release, r.title].map((v, i) => (
                  <td key={i} className={cn('px-4 py-2', v ? 'text-fg' : 'text-red-300')}>
                    {v || '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-fg-muted">
        {t('xTable.summary', {
          artists: count(rows.map((r) => r.artist).filter(Boolean)),
          releases: count(rows.map((r) => `${r.artist}/${r.release}`)),
          tracks: rows.length,
        })}
        {noCover > 0 && (
          <span className="text-amber-300"> {t('xTable.noCover', { count: noCover })}</span>
        )}
      </p>
      <Button
        className="self-start"
        variant="secondary"
        disabled={!genre}
        onClick={() => onCsv(folderCsv(rows, { genre, language }))}
      >
        <FileSpreadsheet /> {t('xTable.make')}
      </Button>
    </div>
  );
}

function FilesCard({
  kind,
  files,
  onChange,
}: {
  kind: 'audio' | 'cover';
  files: Files;
  onChange: (f: Files) => void;
}) {
  const { t } = useT();
  const Icon = kind === 'audio' ? FileAudio : ImageIcon;
  const size = [...files.values()].reduce((n, f) => n + f.size, 0);
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Icon className="size-5 text-accent" />{' '}
            {t(kind === 'audio' ? 'import.audio' : 'import.covers')}
          </span>
        }
        description={t('import.filesHint')}
      />
      <CardBody className="flex flex-col gap-3">
        <FileDrop kind={kind} multiple compact onFiles={(l) => onChange(addFiles(files, l))} />
        {files.size > 0 && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-fg">
            <CheckCircle2 className="size-4 text-emerald-400" />
            {t('import.filesCount', { count: files.size, size: formatBytes(size) })}
            <Button size="sm" variant="ghost" onClick={() => onChange(new Map())}>
              {t('import.clearFiles')}
            </Button>
          </p>
        )}
      </CardBody>
    </Card>
  );
}

export default function ImportPage() {
  const { t } = useT();
  const { can } = useSession();
  const api = releaseUploadApi();
  const canWrite = can('catalog.write');
  const [step, setStep] = useState(0);
  const [csv, setCsv] = useState<{ name: string; size: number; text: string } | null>(null);
  const [audio, setAudio] = useState<Files>(new Map());
  const [covers, setCovers] = useState<Files>(new Map());
  const [report, setReport] = useState<ImportReport | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [newArtists, setNewArtists] = useState<string[]>([]);
  const [newArtistsAi, setNewArtistsAi] = useState(false);
  const [rights, setRights] = useState(false);
  const [checking, setChecking] = useState(false);
  const [running, setRunning] = useState(false);
  /** Artist nomi (kichik harfda) → id: server topganlari va import paytida yaratilganlari. */
  const artistIds = useRef(new Map<string, string>());
  /** Qayta urinishda yuklangan fayl yana yuborilmaydi: `reliz|fayl` → uploadId. */
  const uploaded = useRef(new Map<string, string>());
  const folder = useRef<HTMLInputElement>(null);

  /** Butun papka: audio va rasmlar ajratib olinadi, boshqa fayllar e'tiborsiz qoladi. */
  const pickFolder = (list: FileList | null) => {
    const all = Array.from(list ?? []).filter((f) => !f.name.startsWith('.'));
    const a = all.filter((f) => validateFile(f, 'audio').ok);
    const c = all.filter((f) => validateFile(f, 'cover').ok);
    setAudio((p) => addFiles(p, a));
    setCovers((p) => addFiles(p, c));
    toast.success(t('import.folderFound', { audio: a.length, covers: c.length }));
  };

  useEffect(() => {
    if (!running) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    // Uzoq yuklashda kompyuter uxlab qolmasin (brauzer qo'llamasa — jim o'tadi)
    let lock: WakeLockSentinel | null = null;
    let ended = false;
    const awake = () => {
      if (document.visibilityState !== 'visible') return;
      void navigator.wakeLock?.request('screen').then(
        (l) => (ended ? void l.release() : (lock = l)),
        () => undefined,
      );
    };
    awake();
    document.addEventListener('visibilitychange', awake);
    return () => {
      ended = true;
      window.removeEventListener('beforeunload', h);
      document.removeEventListener('visibilitychange', awake);
      void lock?.release();
    };
  }, [running]);

  const issueText = (i: ImportIssue) => {
    const [code, row] = i.message.split(':');
    return t(`import.issues.${code as 'required'}`, { row: row ?? '' });
  };

  const validate = async () => {
    if (!csv) return;
    setChecking(true);
    try {
      const raw = parseCsv(csv.text);
      const files = {
        audio: new FileIndex(new Set(audio.keys())),
        cover: new FileIndex(new Set(covers.keys())),
      };
      const rows = resolveFiles(importRows(raw), files);
      let rep = validateImport(raw, files);
      const genres = new Map<number, string>();
      if (!rep.missingColumns.length && rows.length) {
        const server = await api.checkCsv(toServerCsv(rows), [...audio.keys(), ...covers.keys()]);
        artistIds.current = new Map();
        for (const r of server.rows) {
          const row = rows[r.row - 2];
          if (row && r.artistId) artistIds.current.set(row.artist.toLowerCase(), r.artistId);
          if (r.genreId) genres.set(r.row, r.genreId);
        }
        rep = mergeServerReport(rep, server);
        rep = await checkCovers(rep, rows);
      }
      const list = importableReleases(rows, rep);
      setReport(rep);
      setJobs(
        list.map((g) => ({
          ...g,
          genreId: genres.get(g.rows[0]!.row) ?? '',
          state: 'waiting',
          progress: 0,
        })),
      );
      setNewArtists([
        ...new Map(
          list
            .filter((g) => !artistIds.current.has(g.artist.toLowerCase()))
            .map((g) => [g.artist.toLowerCase(), g.artist]),
        ).values(),
      ]);
      uploaded.current = new Map();
      setStep(1);
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setChecking(false);
    }
  };

  /** Muqova o'lchami serverga yuklashdan oldin tekshiriladi (kvadrat, ≥ COVER_MIN_SIZE). */
  const checkCovers = async (
    rep: ImportReport,
    rows: ReturnType<typeof importRows>,
  ): Promise<ImportReport> => {
    const bad = new Set<string>();
    const used = new Set(rows.map((r) => r.cover));
    for (const [name, f] of covers) {
      if (!used.has(name)) continue;
      const { width, height } = await readImageSize(f).catch(() => ({ width: 0, height: 0 }));
      if (width !== height || width < COVER_MIN_SIZE) bad.add(name);
    }
    return withCoverIssues(rep, rows, bad);
  };

  const patchJob = (key: string, p: Partial<Job>) =>
    setJobs((l) => l.map((j) => (j.key === key ? { ...j, ...p } : j)));

  const upload = async (
    job: Job,
    kind: 'audio' | 'cover',
    name: string,
    onProgress: (f: number) => void,
  ): Promise<string> => {
    const id = `${job.key}|${name}`;
    const have = uploaded.current.get(id);
    if (have) return have;
    const file = (kind === 'audio' ? audio : covers).get(name);
    if (!file) throw new Error('FILE_MISSING');
    let up = '';
    for (let n = 0; !up; n++)
      try {
        up = await api.upload(kind, file, onProgress);
      } catch (e) {
        // Server rad etgan fayl (4xx) qayta yuborilmaydi — faqat tarmoq, 5xx va "juda ko'p so'rov"
        const rejected =
          e instanceof ApiRequestError && e.status >= 400 && e.status < 500 && e.status !== 429;
        if (rejected || n >= RETRY_DELAYS.length) throw e;
        await new Promise((r) => setTimeout(r, RETRY_DELAYS[n]));
      }
    uploaded.current.set(id, up);
    return up;
  };

  const importOne = async (job: Job) => {
    const total = job.rows.length + 1;
    const parts = new Map<string, number>();
    const report = (k: string) => (f: number) => {
      parts.set(k, f);
      patchJob(job.key, { progress: [...parts.values()].reduce((a, b) => a + b, 0) / total });
    };
    patchJob(job.key, { state: 'uploading', progress: 0, error: undefined });
    try {
      const coverUploadId = await upload(job, 'cover', job.cover, report('cover'));
      const ids: string[] = [];
      let next = 0;
      await Promise.all(
        Array.from({ length: Math.min(PARALLEL, job.rows.length) }, async () => {
          while (next < job.rows.length) {
            const i = next++;
            ids[i] = await upload(job, 'audio', job.rows[i]!.audio, report(`a${i}`));
          }
        }),
      );
      const first = job.rows[0]!;
      await api.createRelease({
        artistId: artistIds.current.get(job.artist.toLowerCase())!,
        type: releaseTypeFor(job.rows.length),
        title: job.title,
        genreId: job.genreId,
        language: first.language as Lang,
        coverUploadId,
        releaseDate: first.date || null,
        tracks: job.rows.map((r, i) => ({
          title: r.title,
          explicit: isExplicit(r),
          isrc: r.isrc || undefined,
          audioUploadId: ids[i]!,
        })),
        rightsConfirmed: true,
      });
      patchJob(job.key, { state: 'sent', progress: 1 });
    } catch (e) {
      patchJob(job.key, { state: 'failed', error: errorText(e, t) });
    }
  };

  /** Javobi yetib kelmagan reliz serverda yaratilgan bo'lishi mumkin: qayta urinishdan oldin so'raladi. */
  const withoutExisting = async (list: Job[]): Promise<Job[]> => {
    const rows = list.flatMap((j) => j.rows.map((r) => ({ key: j.key, r })));
    const server = await api.checkCsv(toServerCsv(rows.map((x) => x.r)), []);
    const done = new Set(
      server.rows.filter((r) => r.existingReleaseId).map((r) => rows[r.row - 2]?.key),
    );
    for (const key of done)
      if (key) patchJob(key, { state: 'sent', progress: 1, error: undefined });
    return list.filter((j) => !done.has(j.key));
  };

  const run = async (all: Job[], retry = false) => {
    setRunning(true);
    try {
      const list = retry ? await withoutExisting(all) : all;
      // Avval artistlar: qayta tasdiqlash (step-up) so'ralsa — import boshida, o'rtasida emas.
      for (const name of newArtists) {
        const key = name.toLowerCase();
        if (!artistIds.current.has(key))
          artistIds.current.set(key, (await api.createArtist(name, newArtistsAi)).id);
      }
      setStep(2);
      let next = 0;
      await Promise.all(
        Array.from({ length: RELEASES_PARALLEL }, async () => {
          while (next < list.length) await importOne(list[next++]!);
        }),
      );
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setRunning(false);
    }
  };
  const reset = () => {
    setStep(0);
    setCsv(null);
    setAudio(new Map());
    setCovers(new Map());
    setReport(null);
    setJobs([]);
    setRights(false);
  };
  const steps = [
    { id: 'files', label: t('import.step1') },
    { id: 'check', label: t('import.step2') },
    { id: 'run', label: t('import.step3') },
  ];
  const { sent, failed } = useMemo(
    () => ({
      sent: jobs.filter((j) => j.state === 'sent').length,
      failed: jobs.filter((j) => j.state === 'failed'),
    }),
    [jobs],
  );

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
          <Card className="lg:col-span-2">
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
                compact
                onFiles={async ([f]) =>
                  f && setCsv({ name: f.name, size: f.size, text: await f.text() })
                }
              />
              {csv && (
                <p className="flex flex-wrap items-center gap-2 text-sm text-fg">
                  <CheckCircle2 className="size-4 text-emerald-400" /> {csv.name} ·{' '}
                  {formatBytes(csv.size)}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      downloadBlob(
                        csv.name,
                        new Blob([`\ufeff${csv.text.replace(/^\ufeff/, '')}`], {
                          type: 'text/csv;charset=utf-8',
                        }),
                      )
                    }
                  >
                    <Download /> {t('xTable.download')}
                  </Button>
                </p>
              )}
            </CardBody>
          </Card>
          <Card className="lg:col-span-2">
            <CardBody className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold text-fg">{t('import.folder')}</p>
                  <p className="mt-1 text-sm text-fg-muted">{t('import.folderHint')}</p>
                </div>
                <Button
                  variant="secondary"
                  className="shrink-0"
                  onClick={() => folder.current?.click()}
                >
                  <FolderOpen /> {t('import.folderPick')}
                </Button>
              </div>
              {audio.size > 0 && (
                <FolderTable
                  audio={audio}
                  covers={covers}
                  onCsv={(text) => {
                    setCsv({ name: 'arxiv.csv', size: new Blob([text]).size, text });
                    toast.success(t('xTable.made'));
                  }}
                />
              )}
              <input
                ref={(el) => {
                  folder.current = el;
                  el?.setAttribute('webkitdirectory', '');
                }}
                type="file"
                multiple
                className="sr-only"
                tabIndex={-1}
                aria-label={t('import.folderPick')}
                onChange={(e) => {
                  pickFolder(e.target.files);
                  e.target.value = '';
                }}
              />
            </CardBody>
          </Card>
          <FilesCard kind="audio" files={audio} onChange={setAudio} />
          <FilesCard kind="cover" files={covers} onChange={setCovers} />
          <div className="flex justify-end lg:col-span-2">
            <Button size="lg" disabled={!csv || checking} onClick={() => void validate()}>
              {checking ? t('import.validating') : t('import.validate')}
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
                  {!report.issues.length && (
                    <tr>
                      <td colSpan={4} className="px-5 py-4 text-fg-muted">
                        {t('import.allGood')}
                      </td>
                    </tr>
                  )}
                  {report.issues.map((i, k) => (
                    <tr key={k}>
                      <td className="px-5 py-2 tabular text-fg-muted">{i.row}</td>
                      <td className="px-3 py-2 font-mono text-xs text-fg">{i.field}</td>
                      <td className="px-3 py-2">
                        <Badge tone={i.level === 'error' ? 'danger' : 'warning'} dot>
                          {i.level === 'error' ? t('import.errors') : t('import.warnings')}
                        </Badge>
                      </td>
                      <td className="min-w-52 px-3 py-2 text-fg-muted">{issueText(i)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          {report.skipped.size > 0 && (
            <Callout tone="info">{t('import.already', { count: report.skipped.size })}</Callout>
          )}
          {newArtists.length > 0 && (
            <Callout tone="warning">
              {t('import.newArtists', { names: newArtists.join(', ') })}
              <label className="mt-2 flex min-h-10 cursor-pointer items-center gap-3 text-fg">
                <Checkbox
                  checked={newArtistsAi}
                  onCheckedChange={(v) => setNewArtistsAi(v === true)}
                />
                {t('xAi.newArtists')}
              </label>
            </Callout>
          )}
          {!canWrite && <Callout tone="warning">{t('import.noWrite')}</Callout>}
          <label className="flex cursor-pointer items-start gap-3 text-sm text-fg">
            <Checkbox
              className="mt-0.5"
              checked={rights}
              onCheckedChange={(v) => setRights(v === true)}
            />
            {t('xUpload.rights')}
          </label>
          <div className="flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center">
            <Button variant="ghost" disabled={running} onClick={() => setStep(0)}>
              {t('common.back')}
            </Button>
            <div className="flex flex-col items-end gap-1">
              <Button
                size="lg"
                disabled={!jobs.length || !rights || !canWrite || running}
                onClick={() => void run(jobs)}
              >
                {t('import.start', { count: jobs.length })}
              </Button>
              {report.errors > 0 && (
                <span className="text-xs text-fg-subtle">{t('import.skipErrors')}</span>
              )}
            </div>
          </div>
        </div>
      )}
      {step === 2 && (
        <Card>
          <CardBody className="flex flex-col gap-4">
            <div aria-live="polite" className="flex flex-col gap-2">
              {running ? (
                <>
                  <p className="font-semibold text-fg">
                    {t('import.importing', { done: sent + failed.length, total: jobs.length })}
                  </p>
                  <Progress
                    value={jobs.reduce((n, j) => n + j.progress, 0) / jobs.length}
                    label={t('import.step3')}
                  />
                </>
              ) : (
                <>
                  {sent > 0 && (
                    <Callout tone="success">{t('import.done', { count: sent })}</Callout>
                  )}
                  {failed.length > 0 && (
                    <Callout tone="danger">
                      {t('import.doneFailed', { count: failed.length })}
                    </Callout>
                  )}
                </>
              )}
            </div>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {jobs.map((j) => (
                <li key={j.key} className="flex flex-col gap-1 px-4 py-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate text-fg">
                      {j.title} <span className="text-fg-subtle">· {j.artist}</span>
                    </span>
                    <Badge
                      dot
                      tone={
                        j.state === 'sent'
                          ? 'success'
                          : j.state === 'failed'
                            ? 'danger'
                            : j.state === 'uploading'
                              ? 'warning'
                              : 'neutral'
                      }
                    >
                      {t(`import.state.${j.state}`)}
                      {j.state === 'uploading' && ` ${Math.round(j.progress * 100)}%`}
                    </Badge>
                  </div>
                  {j.error && <p className="text-xs text-red-300">{j.error}</p>}
                </li>
              ))}
            </ul>
            {!running && (
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="secondary"
                  onClick={() =>
                    downloadCsv('import-result.csv', [
                      ['artist', 'release', 'state', 'error'],
                      ...jobs.map((j) => [j.artist, j.title, j.state, j.error ?? '']),
                    ])
                  }
                >
                  <Download /> {t('import.downloadReport')}
                </Button>
                {failed.length > 0 && (
                  <Button variant="secondary" onClick={() => void run(failed, true)}>
                    <RotateCcw /> {t('import.retry')}
                  </Button>
                )}
                <Button onClick={reset}>{t('import.again')}</Button>
              </div>
            )}
          </CardBody>
        </Card>
      )}
    </>
  );
}
