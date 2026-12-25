'use client';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CornerDownLeft,
  Download,
  FileAudio,
  FileUp,
  Hand,
  Minus,
  Plus,
  RotateCcw,
  Save,
  Undo2,
} from 'lucide-react';
import { LYRICS_LANGUAGES, type LyricsUpdate } from '@zornavo/shared';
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
import { errorMessage, getApi } from '@/lib/api';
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

type LyricsLang = LyricsUpdate['language'];
const toLines = (text: string): LrcLine[] =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => ({ time: null, text: l }));
/** Trek tili (reliz tili kodi) → matn tili. */
const lyricsLangOf = (lang: string | null | undefined): LyricsLang =>
  lang === 'uz'
    ? 'uz-Latn'
    : lang && (LYRICS_LANGUAGES as readonly string[]).includes(lang)
      ? (lang as LyricsLang)
      : lang === 'ru' || lang === 'en'
        ? lang
        : 'uz-Latn';

function LyricsInner() {
  const { t } = useT();
  const { mode, can } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const params = useSearchParams();
  const releases = useQuery({ queryKey: ['releases', mode], queryFn: () => api.releases(mode) });
  // Matn yozish mumkin bo'lgan relizlar: ko'rib chiqilayotgan va olib tashlanganlardan tashqari.
  const editable = useMemo(
    () =>
      (releases.data ?? []).filter(
        (r) =>
          r.status !== 'in_review' &&
          r.status !== 'taken_down' &&
          (mode === 'artist'
            ? can('release.upload', r.labelId ?? undefined)
            : can('release.uploadOnBehalf')),
      ),
    [releases.data, mode, can],
  );
  const [releaseId, setReleaseId] = useState<string>(params.get('release') ?? '');
  const release = useQuery({
    queryKey: ['release', releaseId],
    queryFn: () => api.getRelease(releaseId),
    enabled: !!releaseId,
  });
  const tracks = useMemo(
    () =>
      (release.data?.tracks ?? []).map((tr) => ({
        id: tr.id,
        title: tr.title,
        artistName: release.data!.primaryArtist.name,
        status: tr.status,
        language: tr.language,
        lyrics: tr.lyrics,
      })),
    [release.data],
  );
  const [trackId, setTrackId] = useState<string>(params.get('track') ?? '');
  const [language, setLanguage] = useState<LyricsLang>('uz-Latn');
  const [text, setText] = useState(publicEnv.useMocks ? SAMPLE : '');
  const [lines, setLines] = useState<LrcLine[]>(() => (publicEnv.useMocks ? toLines(SAMPLE) : []));
  const [localAudio, setLocalAudio] = useState<string | null>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const [time, setTime] = useState(0);
  const [src, setSrc] = useState<string | null>(null);
  const player = useRef<AudioPreviewHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!releaseId && editable[0]) setReleaseId(editable[0].id);
  }, [editable, releaseId]);
  useEffect(() => {
    if (tracks.length && !tracks.some((x) => x.id === trackId)) setTrackId(tracks[0].id);
  }, [tracks, trackId]);

  // Tanlangan trekning saqlangan matni (sinxron bo'lsa — vaqtlari bilan) tahrirlagichga yuklanadi.
  const loadedKey = useRef<string>('');
  useEffect(() => {
    const tr = tracks.find((x) => x.id === trackId);
    if (!tr || loadedKey.current === `${releaseId}:${trackId}`) return;
    loadedKey.current = `${releaseId}:${trackId}`;
    const saved = tr.lyrics[0];
    setLanguage(saved ? lyricsLangOf(saved.language) : lyricsLangOf(tr.language));
    if (saved?.syncedLrc) {
      const parsed = parseLrc(saved.syncedLrc);
      setLines(parsed.lines);
      setText(saved.plainText ?? parsed.lines.map((l) => l.text).join('\n'));
    } else if (saved?.plainText) {
      setText(saved.plainText);
      setLines(toLines(saved.plainText));
    } else if (!publicEnv.useMocks) {
      setText('');
      setLines([]);
    }
  }, [tracks, trackId, releaseId]);

  // Audio: foydalanuvchi kompyuteridagi fayl (master); mock rejimda — sintez qilingan namuna.
  useEffect(() => {
    if (localAudio) {
      setSrc(localAudio);
      return;
    }
    if (!publicEnv.useMocks) return setSrc(null);
    const url = URL.createObjectURL(synthDemoSong(48, trackId.length + 3));
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [trackId, localAudio]);
  useEffect(
    () => () => {
      if (localAudio) URL.revokeObjectURL(localAudio);
    },
    [localAudio],
  );

  const save = useMutation({
    mutationFn: () => {
      const all = lines.length > 0 && lines.every((l) => l.time !== null);
      const plain = text.trim() || lines.map((l) => l.text).join('\n');
      return api.saveLyrics(releaseId, trackId, {
        language,
        plainText: plain || null,
        syncedLrc: all ? exportLrc(lines) : null,
      });
    },
    onSuccess: (r) => {
      qc.setQueryData(['release', releaseId], r);
      const tr = r.tracks.find((x) => x.id === trackId);
      const live = tr?.status === 'published' || tr?.status === 'scheduled';
      toast.success(live ? t('lyricsX.sentForReview') : t('lyricsX.savedDraft'));
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });

  const done = lines.filter((l) => l.time !== null).length;
  const partial = done > 0 && done < lines.length;
  const canSave =
    !!releaseId && !!trackId && (text.trim().length > 0 || lines.length > 0) && !partial;
  const active = activeLineIndex(lines, time);
  const nextIdx = lines.findIndex((l) => l.time === null);
  const track = tracks.find((x) => x.id === trackId);

  const tap = () => {
    if (nextIdx < 0) return;
    const now = player.current?.audio?.currentTime ?? time;
    const prevTime = lines.slice(0, nextIdx).reduce((m, l) => Math.max(m, l.time ?? 0), 0);
    setLines((ls) =>
      ls.map((l, i) => (i === nextIdx ? { ...l, time: Math.max(now, prevTime) } : l)),
    );
  };
  const undo = () => {
    const last = nextIdx < 0 ? lines.length - 1 : nextIdx - 1;
    if (last < 0) return;
    setLines((ls) => ls.map((l, i) => (i === last ? { ...l, time: null } : l)));
  };
  const nudge = (i: number, d: number) =>
    setLines((ls) =>
      ls.map((l, j) =>
        j === i && l.time !== null ? { ...l, time: Math.max(0, +(l.time + d).toFixed(2)) } : l,
      ),
    );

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
    downloadBlob(
      `${(track?.title ?? 'lyrics').replace(/[^\p{L}\p{N}]+/gu, '_')}.lrc`,
      new Blob([lrc], { type: 'text/plain;charset=utf-8' }),
    );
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

  const preview = useMemo(
    () => [lines[active - 1], lines[active], lines[active + 1]],
    [lines, active],
  );

  return (
    <>
      <PageHeader
        title={t('lyrics.title')}
        description={t('lyrics.subtitle')}
        actions={
          <>
            <input
              ref={fileInput}
              type="file"
              accept=".lrc,.txt,text/plain"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                void importFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button variant="secondary" onClick={() => fileInput.current?.click()}>
              <FileUp /> {t('lyrics.importLrc')}
            </Button>
            <Button variant="secondary" onClick={exportFile} disabled={!done}>
              <Download /> {t('lyrics.exportLrc')}
            </Button>
            <input
              ref={audioInput}
              type="file"
              accept="audio/*"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setLocalAudio(URL.createObjectURL(f));
                e.target.value = '';
              }}
            />
            <Button variant="secondary" onClick={() => audioInput.current?.click()}>
              <FileAudio /> {t('lyricsX.openAudio')}
            </Button>
            <Button onClick={() => save.mutate()} disabled={!canSave} loading={save.isPending}>
              <Save /> {t('lyrics.save')}
            </Button>
          </>
        }
      />
      {publicEnv.useMocks && (
        <Callout tone="info" className="mb-4">
          {t('lyrics.demoNote')}
        </Callout>
      )}
      {releases.data && editable.length === 0 && (
        <Callout tone="info" className="mb-4">
          {t('lyricsX.noReleases')}{' '}
          <Link href="/releases" className="font-semibold underline">
            {t('nav.releases')}
          </Link>
        </Callout>
      )}
      {partial && (
        <Callout tone="warning" className="mb-4">
          {t('lyricsX.partialSync', { done, total: lines.length })}
        </Callout>
      )}
      {!src && (
        <Callout tone="info" className="mb-4">
          {t('lyricsX.audioHint')}
        </Callout>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardBody className="flex flex-col gap-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <Field label={t('lyricsX.release')} className="sm:w-56">
                  <Select
                    value={releaseId || undefined}
                    onValueChange={(v) => {
                      setReleaseId(v);
                      setTrackId('');
                    }}
                    options={editable.map((r) => ({ value: r.id, label: r.title }))}
                    placeholder={t('common.select')}
                  />
                </Field>
                <Field label={t('lyrics.chooseTrack')} className="sm:w-56">
                  <Select
                    value={trackId || undefined}
                    onValueChange={setTrackId}
                    options={tracks.map((x) => ({
                      value: x.id,
                      label: `${x.title} — ${x.artistName}`,
                    }))}
                    placeholder={t('common.select')}
                  />
                </Field>
                <Field label={t('lyricsX.language')} className="sm:w-40">
                  <Select
                    value={language}
                    onValueChange={(v) => setLanguage(v as LyricsLang)}
                    options={LYRICS_LANGUAGES.map((l) => ({
                      value: l,
                      label: t(`lyricsX.languages.${l}`),
                    }))}
                  />
                </Field>
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex justify-between text-xs text-fg-muted">
                    <span>{t('lyrics.progress', { done, total: lines.length })}</span>
                  </div>
                  <Progress
                    value={lines.length ? done / lines.length : 0}
                    label={t('lyrics.progress', { done, total: lines.length })}
                  />
                </div>
              </div>
              <AudioPreview
                ref={player}
                src={src}
                label={t('lyrics.chooseTrack')}
                onTime={setTime}
                playLabel="Play"
                pauseLabel="Pause"
              />
              <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
                <Button
                  size="lg"
                  className="h-14 min-w-0 flex-1 text-base"
                  onClick={tap}
                  disabled={nextIdx < 0}
                >
                  <Hand /> {t('lyrics.tap')}
                  {nextIdx >= 0 && (
                    <span className="ml-1 max-w-[50%] truncate font-normal opacity-70">
                      — {lines[nextIdx].text}
                    </span>
                  )}
                </Button>
                <div className="flex shrink-0 gap-2">
                  <Button
                    variant="secondary"
                    size="lg"
                    className="h-14 flex-1"
                    onClick={undo}
                    disabled={!done}
                    aria-label={t('lyrics.undo')}
                  >
                    <Undo2 /> <span className="sm:hidden">{t('lyrics.undo')}</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="lg"
                    className="h-14"
                    onClick={() => setLines((ls) => ls.map((l) => ({ ...l, time: null })))}
                    disabled={!done}
                    aria-label={t('lyrics.reset')}
                  >
                    <RotateCcw />
                  </Button>
                </div>
              </div>
              <p className="hidden flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-subtle sm:flex">
                <span className="flex items-center gap-1">
                  <Kbd>Space</Kbd>/
                  <Kbd>
                    <CornerDownLeft className="size-3" />
                  </Kbd>{' '}
                  {t('lyrics.tap').toLowerCase()}
                </span>
                <span className="flex items-center gap-1">
                  <Kbd>⌫</Kbd> {t('lyrics.undo').toLowerCase()}
                </span>
                <span className="flex items-center gap-1">
                  <Kbd>←</Kbd>
                  <Kbd>→</Kbd> {t('lyrics.seekHint')}
                </span>
                <span className="flex items-center gap-1">
                  <Kbd>P</Kbd> {t('lyrics.playPause')}
                </span>
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t('lyrics.syncTitle')} />
            <CardBody className="pt-3">
              {lines.length === 0 ? (
                <p className="py-8 text-center text-sm text-fg-muted">{t('lyrics.empty')}</p>
              ) : (
                <ol
                  ref={listRef}
                  className="flex max-h-[440px] flex-col gap-1 overflow-y-auto pr-1"
                >
                  {lines.map((l, i) => (
                    <li
                      key={i}
                      data-line={i}
                      className={cn(
                        'group flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors',
                        i === active
                          ? 'bg-accent/10 ring-1 ring-inset ring-accent/30'
                          : i === nextIdx
                            ? 'bg-white/[0.04]'
                            : '',
                      )}
                    >
                      <span className="tabular w-6 shrink-0 text-right text-xs text-fg-subtle">
                        {i + 1}
                      </span>
                      <span
                        className={cn(
                          'tabular w-[76px] shrink-0 rounded px-1.5 py-0.5 text-center font-mono text-xs',
                          l.time === null ? 'text-fg-subtle' : 'bg-white/5 text-accent',
                        )}
                      >
                        {l.time === null ? t('lyrics.notSet') : formatLrcTime(l.time)}
                      </span>
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate text-sm',
                          i === active ? 'font-semibold text-fg' : 'text-fg-muted',
                        )}
                      >
                        {l.text}
                      </span>
                      {l.time !== null && (
                        <span className="flex shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t('lyrics.nudgeBack')}
                            onClick={() => nudge(i, -0.1)}
                          >
                            <Minus />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t('lyrics.nudgeForward')}
                            onClick={() => nudge(i, 0.1)}
                          >
                            <Plus />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => player.current?.seek(l.time ?? 0)}
                          >
                            {t('lyrics.jump')}
                          </Button>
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
              <div
                className="flex min-h-44 flex-col justify-center gap-3 rounded-xl bg-gradient-to-br from-amber-500/20 via-bg-overlay to-bg p-5 text-center"
                aria-live="polite"
              >
                <p className="truncate text-sm text-fg-subtle">{preview[0]?.text ?? '\u00a0'}</p>
                <p className="text-xl font-bold leading-snug text-fg text-balance">
                  {preview[1]?.text ?? '♪'}
                </p>
                <p className="truncate text-sm text-fg-subtle">{preview[2]?.text ?? '\u00a0'}</p>
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t('lyrics.plainTitle')} description={t('lyrics.plainHint')} />
            <CardBody className="flex flex-col gap-3">
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t('lyrics.placeholder')}
                className="min-h-64 font-mono text-[13px]"
                aria-label={t('lyrics.plainTitle')}
              />
              <Button
                variant="secondary"
                onClick={() => {
                  const ls = text
                    .split('\n')
                    .map((l) => l.trim())
                    .filter(Boolean);
                  setLines(
                    ls.map((l, i) => ({
                      text: l,
                      time: lines[i]?.text === l ? lines[i].time : null,
                    })),
                  );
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

export default function LyricsPage() {
  return (
    <Suspense>
      <LyricsInner />
    </Suspense>
  );
}
