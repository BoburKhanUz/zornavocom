'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CornerDownLeft, Download, FileUp, Hand, Minus, Plus, RotateCcw, Save, Undo2 } from 'lucide-react';
import {
  AudioPreview,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  Field,
  Kbd,
  PageHeader,
  Progress,
  Select,
  Textarea,
  cn,
  downloadBlob,
  publicEnv,
  synthDemoSong,
  toast,
  useHotkeys,
  validateFile,
  type AudioPreviewHandle,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useSession } from '@/components/session';
import { activeLineIndex, exportLrc, formatLrcTime, parseLrc, type LrcLine } from '@/lib/lrc';

const SAMPLE = `Tong otganda shahrim uyg'onadi
Ko'chalarda bahor hidi kezadi
Sening ovozing yodimga tushadi
Yuragimda bir kuy qoladi

Samarqand tunlari, yulduzli osmon
Seni kutaman har kecha, har zamon
Samarqand tunlari, sokin va oydin
Qaytib kelgin, bo'lsin dil ravshan`;

export default function LyricsPage() {
  const { t } = useT();
  const { mode } = useSession();
  const api = getApi();
  const stats = useQuery({ queryKey: ['stats', mode, '28d', 'all'], queryFn: () => api.stats(mode, '28d') });
  const tracks = useMemo(() => stats.data?.topTracks ?? [], [stats.data]);
  const [trackId, setTrackId] = useState<string>('');
  const [text, setText] = useState(SAMPLE);
  const [lines, setLines] = useState<LrcLine[]>(() => SAMPLE.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => ({ time: null, text: l })));
  const [time, setTime] = useState(0);
  const [src, setSrc] = useState<string | null>(null);
  const player = useRef<AudioPreviewHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!trackId && tracks[0]) setTrackId(tracks[0].id);
  }, [tracks, trackId]);

  // Namuna audio (mock rejim). Haqiqiy rejimda API trekning preview havolasini beradi.
  useEffect(() => {
    const url = URL.createObjectURL(synthDemoSong(48, trackId.length + 3));
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [trackId]);

  const done = lines.filter((l) => l.time !== null).length;
  const active = activeLineIndex(lines, time);
  const nextIdx = lines.findIndex((l) => l.time === null);
  const track = tracks.find((x) => x.id === trackId);

  const tap = () => {
    if (nextIdx < 0) return;
    const now = player.current?.audio?.currentTime ?? time;
    const prevTime = lines.slice(0, nextIdx).reduce((m, l) => Math.max(m, l.time ?? 0), 0);
    setLines((ls) => ls.map((l, i) => (i === nextIdx ? { ...l, time: Math.max(now, prevTime) } : l)));
  };
  const undo = () => {
    const last = nextIdx < 0 ? lines.length - 1 : nextIdx - 1;
    if (last < 0) return;
    setLines((ls) => ls.map((l, i) => (i === last ? { ...l, time: null } : l)));
  };
  const nudge = (i: number, d: number) => setLines((ls) => ls.map((l, j) => (j === i && l.time !== null ? { ...l, time: Math.max(0, +(l.time + d).toFixed(2)) } : l)));

  useHotkeys({
    ' ': () => tap(),
    enter: () => tap(),
    backspace: () => undo(),
    arrowright: () => player.current?.seekBy(5),
    arrowleft: () => player.current?.seekBy(-5),
    p: () => player.current?.toggle(),
  });

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-line="${Math.max(active, 0)}"]`);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [active]);

  const exportFile = () => {
    const lrc = exportLrc(lines, { title: track?.title, artist: track?.artistName });
    downloadBlob(`${(track?.title ?? 'lyrics').replace(/[^\p{L}\p{N}]+/gu, '_')}.lrc`, new Blob([lrc], { type: 'text/plain;charset=utf-8' }));
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    const check = validateFile(file, 'lyrics');
    if (!check.ok) {
      toast.error(t('upload.invalidType', { types: 'LRC, TXT' }));
      return;
    }
    const parsed = parseLrc(await file.text());
    if (!parsed.lines.length) {
      toast.error(t('lyrics.importInvalid', { count: parsed.invalid }));
      return;
    }
    setLines(parsed.lines);
    setText(parsed.lines.map((l) => l.text).join('\n'));
    toast.success(t('lyrics.imported', { count: parsed.lines.length }));
    if (parsed.invalid) toast.warning(t('lyrics.importInvalid', { count: parsed.invalid }));
  };

  const preview = useMemo(() => [lines[active - 1], lines[active], lines[active + 1]], [lines, active]);

  return (
    <>
      <PageHeader
        title={t('lyrics.title')}
        description={t('lyrics.subtitle')}
        actions={
          <>
            <input ref={fileInput} type="file" accept=".lrc,.txt,text/plain" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => {
              void importFile(e.target.files?.[0]);
              e.target.value = '';
            }} />
            <Button variant="secondary" onClick={() => fileInput.current?.click()}>
              <FileUp /> {t('lyrics.importLrc')}
            </Button>
            <Button variant="secondary" onClick={exportFile} disabled={!done}>
              <Download /> {t('lyrics.exportLrc')}
            </Button>
            <Button onClick={() => toast.success(t('lyrics.saved'))} disabled={!done}>
              <Save /> {t('lyrics.save')}
            </Button>
          </>
        }
      />
      {publicEnv.useMocks && <Callout tone="info" className="mb-4">{t('lyrics.demoNote')}</Callout>}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardBody className="flex flex-col gap-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <Field label={t('lyrics.chooseTrack')} className="sm:w-72">
                  <Select value={trackId || undefined} onValueChange={setTrackId} options={tracks.map((x) => ({ value: x.id, label: `${x.title} — ${x.artistName}` }))} placeholder={t('common.select')} />
                </Field>
                <div className="flex-1">
                  <div className="mb-1.5 flex justify-between text-xs text-fg-muted">
                    <span>{t('lyrics.progress', { done, total: lines.length })}</span>
                  </div>
                  <Progress value={lines.length ? done / lines.length : 0} label={t('lyrics.progress', { done, total: lines.length })} />
                </div>
              </div>
              <AudioPreview ref={player} src={src} label={t('lyrics.chooseTrack')} onTime={setTime} playLabel="Play" pauseLabel="Pause" />
              <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
                <Button size="lg" className="h-14 min-w-0 flex-1 text-base" onClick={tap} disabled={nextIdx < 0}>
                  <Hand /> {t('lyrics.tap')}
                  {nextIdx >= 0 && <span className="ml-1 max-w-[50%] truncate font-normal opacity-70">— {lines[nextIdx].text}</span>}
                </Button>
                <div className="flex shrink-0 gap-2">
                  <Button variant="secondary" size="lg" className="h-14 flex-1" onClick={undo} disabled={!done} aria-label={t('lyrics.undo')}>
                    <Undo2 /> <span className="sm:hidden">{t('lyrics.undo')}</span>
                  </Button>
                  <Button variant="ghost" size="lg" className="h-14" onClick={() => setLines((ls) => ls.map((l) => ({ ...l, time: null })))} disabled={!done} aria-label={t('lyrics.reset')}>
                    <RotateCcw />
                  </Button>
                </div>
              </div>
              <p className="hidden flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-subtle sm:flex">
                <span className="flex items-center gap-1"><Kbd>Space</Kbd>/<Kbd><CornerDownLeft className="size-3" /></Kbd> {t('lyrics.tap').toLowerCase()}</span>
                <span className="flex items-center gap-1"><Kbd>⌫</Kbd> {t('lyrics.undo').toLowerCase()}</span>
                <span className="flex items-center gap-1"><Kbd>←</Kbd><Kbd>→</Kbd> {t('lyrics.seekHint')}</span>
                <span className="flex items-center gap-1"><Kbd>P</Kbd> {t('lyrics.playPause')}</span>
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t('lyrics.syncTitle')} />
            <CardBody className="pt-3">
              {lines.length === 0 ? (
                <p className="py-8 text-center text-sm text-fg-muted">{t('lyrics.empty')}</p>
              ) : (
                <ol ref={listRef} className="flex max-h-[440px] flex-col gap-1 overflow-y-auto pr-1">
                  {lines.map((l, i) => (
                    <li
                      key={i}
                      data-line={i}
                      className={cn(
                        'group flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors',
                        i === active ? 'bg-accent/10 ring-1 ring-inset ring-accent/30' : i === nextIdx ? 'bg-white/[0.04]' : '',
                      )}
                    >
                      <span className="tabular w-6 shrink-0 text-right text-xs text-fg-subtle">{i + 1}</span>
                      <span className={cn('tabular w-[76px] shrink-0 rounded px-1.5 py-0.5 text-center font-mono text-xs', l.time === null ? 'text-fg-subtle' : 'bg-white/5 text-accent')}>
                        {l.time === null ? t('lyrics.notSet') : formatLrcTime(l.time)}
                      </span>
                      <span className={cn('min-w-0 flex-1 truncate text-sm', i === active ? 'font-semibold text-fg' : 'text-fg-muted')}>{l.text}</span>
                      {l.time !== null && (
                        <span className="flex shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                          <Button variant="ghost" size="icon-sm" aria-label={t('lyrics.nudgeBack')} onClick={() => nudge(i, -0.1)}><Minus /></Button>
                          <Button variant="ghost" size="icon-sm" aria-label={t('lyrics.nudgeForward')} onClick={() => nudge(i, 0.1)}><Plus /></Button>
                          <Button variant="ghost" size="sm" onClick={() => player.current?.seek(l.time ?? 0)}>{t('lyrics.jump')}</Button>
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          <Card className="overflow-hidden">
            <CardHeader title={t('lyrics.preview')} />
            <CardBody>
              <div className="flex min-h-44 flex-col justify-center gap-3 rounded-xl bg-gradient-to-br from-amber-500/20 via-bg-overlay to-bg p-5 text-center" aria-live="polite">
                <p className="truncate text-sm text-fg-subtle">{preview[0]?.text ?? '\u00a0'}</p>
                <p className="text-xl font-bold leading-snug text-fg text-balance">{preview[1]?.text ?? '♪'}</p>
                <p className="truncate text-sm text-fg-subtle">{preview[2]?.text ?? '\u00a0'}</p>
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t('lyrics.plainTitle')} description={t('lyrics.plainHint')} />
            <CardBody className="flex flex-col gap-3">
              <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={t('lyrics.placeholder')} className="min-h-64 font-mono text-[13px]" aria-label={t('lyrics.plainTitle')} />
              <Button
                variant="secondary"
                onClick={() => {
                  const ls = text.split('\n').map((l) => l.trim()).filter(Boolean);
                  setLines(ls.map((l, i) => ({ text: l, time: lines[i]?.text === l ? lines[i].time : null })));
                }}
              >
                {t('lyrics.applyText')}
              </Button>
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
