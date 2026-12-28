'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, CheckCircle2, ImageIcon, Loader2, Plus, Send } from 'lucide-react';
import {
  COVER_MIN_SIZE,
  RELEASE_LANGUAGES,
  RELEASE_TYPES,
  isrcSchema,
  type ReleaseSubmitResult,
  type ReleaseType,
} from '@zornavo/shared';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  DateInput,
  Field,
  FileDrop,
  Input,
  PageHeader,
  Select,
  UploadRow,
  readAudioDuration,
  readImageSize,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { gapsApi, type PickOption } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { audioState, releaseTypeFor, releaseUploadApi } from '@/lib/api-ext/release-upload';
import { EntityPicker } from '@/components/entity-picker';
import { useSession } from '@/components/session';

type Lang = (typeof RELEASE_LANGUAGES)[number];
interface TrackState {
  key: string;
  file: File;
  title: string;
  isrc: string;
  composer: string;
  lyricist: string;
  explicit: boolean;
  ai: boolean;
  durationSec: number;
  uploadId: string | null;
  status: 'uploading' | 'done' | 'error';
  progress: number;
}
interface CoverState {
  file: File;
  url: string;
  uploadId: string | null;
  status: 'uploading' | 'done' | 'error';
  progress: number;
}

const uid = () => Math.random().toString(36).slice(2, 10);
/** "01 - Bahor_keldi.wav" → "Bahor keldi" */
const titleFromFile = (name: string) =>
  name
    .replace(/\.[^.]+$/, '')
    .replace(/_/g, ' ')
    .replace(/^\d{1,3}\s*[-.)]\s*/, '')
    .trim()
    .slice(0, 200);

export default function NewReleasePage() {
  const [n, setN] = useState(0);
  return <NewRelease key={n} onAnother={() => setN((x) => x + 1)} />;
}

function NewRelease({ onAnother }: { onAnother: () => void }) {
  const { t, locale } = useT();
  const { can } = useSession();
  const api = releaseUploadApi();
  const genres = useQuery({ queryKey: ['res', 'genres'], queryFn: () => getApi().list('genres') });
  const [artist, setArtist] = useState<PickOption | null>(null);
  const [newArtist, setNewArtist] = useState<string | null>(null);
  const [newArtistAi, setNewArtistAi] = useState(false);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [chosenType, setType] = useState<ReleaseType | null>(null);
  const [genreId, setGenreId] = useState('');
  const [language, setLanguage] = useState<Lang | ''>('uz');
  const [date, setDate] = useState('');
  const [copyright, setCopyright] = useState('');
  const [cover, setCover] = useState<CoverState | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [tracks, setTracks] = useState<TrackState[]>([]);
  const [rights, setRights] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ReleaseSubmitResult | null>(null);
  const aborts = useRef(new Map<string, AbortController>());
  const type = chosenType ?? releaseTypeFor(tracks.length);

  const patchTrack = (key: string, p: Partial<TrackState>) =>
    setTracks((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)));

  useEffect(() => {
    const map = aborts.current;
    return () => map.forEach((a) => a.abort());
  }, []);
  const coverUrl = cover?.url;
  useEffect(() => () => void (coverUrl && URL.revokeObjectURL(coverUrl)), [coverUrl]);
  // Yuklangan, lekin yuborilmagan ish tasodifan yo'qolmasin
  const dirty = !result && (tracks.length > 0 || !!cover);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const signalFor = (key: string) => {
    aborts.current.get(key)?.abort();
    const c = new AbortController();
    aborts.current.set(key, c);
    return c.signal;
  };
  const uploadTrack = async (key: string, file: File) => {
    const signal = signalFor(key);
    patchTrack(key, { status: 'uploading', progress: 0 });
    try {
      const uploadId = await api.upload(
        'audio',
        file,
        (progress) => patchTrack(key, { progress }),
        signal,
      );
      patchTrack(key, { status: 'done', uploadId, progress: 1 });
    } catch (e) {
      if (signal.aborted) return;
      patchTrack(key, { status: 'error' });
      toast.error(errorText(e, t));
    }
  };
  const addTracks = (files: File[]) => {
    for (const file of files) {
      const key = uid();
      setTracks((l) => [
        ...l,
        {
          key,
          file,
          title: titleFromFile(file.name),
          isrc: '',
          composer: '',
          lyricist: '',
          explicit: false,
          ai: false,
          durationSec: 0,
          uploadId: null,
          status: 'uploading',
          progress: 0,
        },
      ]);
      void readAudioDuration(file).then((d) => patchTrack(key, { durationSec: Math.round(d) }));
      void uploadTrack(key, file);
    }
  };
  const removeTrack = (key: string) => {
    aborts.current.get(key)?.abort();
    setTracks((l) => l.filter((x) => x.key !== key));
  };
  const move = (i: number, d: -1 | 1) =>
    setTracks((l) => {
      const n = [...l];
      [n[i], n[i + d]] = [n[i + d]!, n[i]!];
      return n;
    });
  const uploadCover = async (file: File) => {
    setCoverError(null);
    const { width, height } = await readImageSize(file).catch(() => ({ width: 0, height: 0 }));
    if (width !== height || width < COVER_MIN_SIZE) {
      setCoverError(t('xUpload.errors.coverSize', { size: COVER_MIN_SIZE, w: width, h: height }));
      return;
    }
    const signal = signalFor('cover');
    setCover({
      file,
      url: URL.createObjectURL(file),
      uploadId: null,
      status: 'uploading',
      progress: 0,
    });
    const patch = (p: Partial<CoverState>) =>
      setCover((c) => (c?.file === file ? { ...c, ...p } : c));
    try {
      const uploadId = await api.upload('cover', file, (progress) => patch({ progress }), signal);
      patch({ status: 'done', uploadId, progress: 1 });
    } catch (e) {
      if (signal.aborted) return;
      patch({ status: 'error' });
      toast.error(errorText(e, t));
    }
  };

  const createArtist = async () => {
    const name = newArtist?.trim();
    if (!name) return;
    setCreating(true);
    try {
      const a = await api.createArtist(name, newArtistAi);
      setArtist({ id: a.id, name: a.name });
      setNewArtist(null);
      setNewArtistAi(false);
      toast.success(t('xUpload.artistCreated', { name: a.name }));
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setCreating(false);
    }
  };

  const trackError = (x: TrackState) => ({
    title: x.title.trim() ? undefined : t('xUpload.errors.trackTitle'),
    isrc: !x.isrc || isrcSchema.safeParse(x.isrc).success ? undefined : t('xUpload.errors.isrc'),
    upload: x.status === 'error' ? t('xUpload.errors.upload') : undefined,
  });
  const errors = {
    artist: artist ? undefined : t('xUpload.errors.artist'),
    title: title.trim() ? undefined : t('xUpload.errors.title'),
    genre: genreId ? undefined : t('xUpload.errors.genre'),
    language: language ? undefined : t('xUpload.errors.language'),
    cover: cover && cover.status !== 'error' ? undefined : t('xUpload.errors.cover'),
    tracks: tracks.length ? undefined : t('xUpload.errors.tracks'),
    type: type === 'single' && tracks.length > 3 ? t('xUpload.errors.single') : undefined,
    rights: rights ? undefined : t('xUpload.errors.rights'),
  };
  const invalid =
    Object.values(errors).some(Boolean) ||
    tracks.some((x) => Object.values(trackError(x)).some(Boolean));
  const uploading = cover?.status === 'uploading' || tracks.some((x) => x.status === 'uploading');
  const show = (e?: string) => (attempted ? e : undefined);

  const submit = async () => {
    setAttempted(true);
    if (invalid) {
      toast.error(t('xUpload.fix'));
      return;
    }
    if (uploading || submitting) return;
    setSubmitting(true);
    try {
      setResult(
        await api.createRelease({
          artistId: artist!.id,
          type,
          title: title.trim(),
          genreId,
          language: language as Lang,
          coverUploadId: cover!.uploadId!,
          releaseDate: date || null,
          copyrightLine: copyright.trim() || undefined,
          tracks: tracks.map((x) => ({
            title: x.title.trim(),
            explicit: x.explicit,
            ai: x.ai || undefined,
            isrc: x.isrc.trim() || undefined,
            durationSec: x.durationSec || undefined,
            audioUploadId: x.uploadId!,
            credits: [
              ...(x.composer.trim()
                ? [{ role: 'composer' as const, name: x.composer.trim() }]
                : []),
              ...(x.lyricist.trim()
                ? [{ role: 'lyricist' as const, name: x.lyricist.trim() }]
                : []),
            ],
          })),
          rightsConfirmed: true,
        }),
      );
      window.scrollTo({ top: 0 });
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setSubmitting(false);
    }
  };

  const genreOptions = useMemo(
    () =>
      (genres.data ?? [])
        .filter((g) => g.active)
        .map((g) => ({ value: g.id, label: g.names[locale] || g.names['uz-Latn'] })),
    [genres.data, locale],
  );

  if (result) return <Submitted result={result} onAnother={onAnother} />;

  return (
    <>
      <PageHeader
        title={t('xUpload.title')}
        description={t('xUpload.subtitle')}
        actions={
          can('catalog.import') && (
            <Button variant="secondary" asChild>
              <Link href="/catalog/import">
                {t('xUpload.manyHint')}: {t('nav.import')}
              </Link>
            </Button>
          )
        }
      />
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <Card className="relative z-10">
          <CardHeader title={t('xUpload.artist')} />
          <CardBody className="flex flex-col gap-3">
            <EntityPicker
              kind="artist"
              value={artist}
              onChange={setArtist}
              search={gapsApi().searchArtists}
              placeholder={t('xUpload.artistSearch')}
            />
            {show(errors.artist) && (
              <p role="alert" className="text-xs text-red-400">
                {errors.artist}
              </p>
            )}
            {!artist &&
              (newArtist === null ? (
                <p className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
                  {t('xUpload.artistMissing')}
                  <Button size="sm" variant="secondary" onClick={() => setNewArtist('')}>
                    <Plus /> {t('xUpload.artistNew')}
                  </Button>
                </p>
              ) : (
                <form
                  className="flex flex-col gap-3 rounded-lg border border-line p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void createArtist();
                  }}
                >
                  <Field label={t('xUpload.artistNew')} hint={t('xUpload.artistNewHint')}>
                    <Input
                      autoFocus
                      value={newArtist}
                      maxLength={120}
                      onChange={(e) => setNewArtist(e.target.value)}
                    />
                  </Field>
                  <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-fg">
                    <Checkbox
                      checked={newArtistAi}
                      onCheckedChange={(v) => setNewArtistAi(v === true)}
                    />
                    {t('xAi.artist')}
                  </label>
                  <div className="flex gap-2">
                    <Button size="sm" type="submit" disabled={!newArtist.trim() || creating}>
                      {t('xUpload.artistCreate')}
                    </Button>
                    <Button
                      size="sm"
                      type="button"
                      variant="ghost"
                      onClick={() => setNewArtist(null)}
                    >
                      {t('common.cancel')}
                    </Button>
                  </div>
                </form>
              ))}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t('xUpload.tracks')} description={t('xUpload.tracksHint')} />
          <CardBody className="flex flex-col gap-4">
            {tracks.map((x, i) => {
              const err = trackError(x);
              return (
                <div key={x.key} className="flex flex-col gap-3 rounded-xl border border-line p-3">
                  <UploadRow
                    name={x.file.name}
                    size={x.file.size}
                    status={x.status}
                    progress={x.progress}
                    onRetry={() => void uploadTrack(x.key, x.file)}
                    onRemove={() => removeTrack(x.key)}
                  />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={`${i + 1}. ${t('xUpload.trackTitle')}`} error={show(err.title)}>
                      <Input
                        value={x.title}
                        maxLength={200}
                        onChange={(e) => patchTrack(x.key, { title: e.target.value })}
                      />
                    </Field>
                    <Field
                      label="ISRC"
                      optionalLabel={t('xUpload.optional')}
                      hint={t('xUpload.isrcHint')}
                      error={err.isrc}
                    >
                      <Input
                        value={x.isrc}
                        maxLength={20}
                        placeholder="UZ-XXX-26-00001"
                        onChange={(e) => patchTrack(x.key, { isrc: e.target.value })}
                      />
                    </Field>
                    <Field label={t('xUpload.composer')} optionalLabel={t('xUpload.optional')}>
                      <Input
                        value={x.composer}
                        maxLength={120}
                        onChange={(e) => patchTrack(x.key, { composer: e.target.value })}
                      />
                    </Field>
                    <Field label={t('xUpload.lyricist')} optionalLabel={t('xUpload.optional')}>
                      <Input
                        value={x.lyricist}
                        maxLength={120}
                        onChange={(e) => patchTrack(x.key, { lyricist: e.target.value })}
                      />
                    </Field>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-x-5">
                      <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-fg-muted">
                        <Checkbox
                          checked={x.explicit}
                          onCheckedChange={(v) => patchTrack(x.key, { explicit: v === true })}
                        />
                        {t('xUpload.explicit')}
                      </label>
                      <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-fg-muted">
                        <Checkbox
                          checked={x.ai}
                          onCheckedChange={(v) => patchTrack(x.key, { ai: v === true })}
                        />
                        {t('xAi.track')}
                      </label>
                    </span>
                    {tracks.length > 1 && (
                      <span className="flex gap-1">
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={i === 0}
                          aria-label={`${t('xUpload.up')}: ${x.title}`}
                          onClick={() => move(i, -1)}
                        >
                          <ArrowUp />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={i === tracks.length - 1}
                          aria-label={`${t('xUpload.down')}: ${x.title}`}
                          onClick={() => move(i, 1)}
                        >
                          <ArrowDown />
                        </Button>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
            <FileDrop kind="audio" multiple compact={tracks.length > 0} onFiles={addTracks} />
            {show(errors.tracks) && (
              <p role="alert" className="text-xs text-red-400">
                {errors.tracks}
              </p>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title={t('xUpload.cover')}
            description={t('xUpload.coverHint', { size: COVER_MIN_SIZE })}
          />
          <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-start">
            {cover && (
              <div className="flex shrink-0 flex-col gap-2">
                <img
                  src={cover.url}
                  alt={t('xUpload.cover')}
                  className="size-40 rounded-xl border border-line object-cover"
                />
              </div>
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              {cover && (
                <UploadRow
                  icon={<ImageIcon className="size-4" />}
                  name={cover.file.name}
                  size={cover.file.size}
                  status={cover.status}
                  progress={cover.progress}
                  onRetry={() => void uploadCover(cover.file)}
                />
              )}
              <FileDrop
                kind="cover"
                compact={!!cover}
                title={cover ? t('xUpload.coverChange') : undefined}
                onFiles={([f]) => f && void uploadCover(f)}
              />
              {(coverError ?? show(errors.cover)) && (
                <p role="alert" className="text-xs text-red-400">
                  {coverError ?? errors.cover}
                </p>
              )}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t('xUpload.release')} />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field
              className="sm:col-span-2"
              label={t('xUpload.releaseTitle')}
              hint={t('xUpload.releaseTitleHint')}
              error={show(errors.title)}
            >
              <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label={t('xUpload.type')} error={show(errors.type)}>
              <Select
                value={type}
                onValueChange={(v) => setType(v as ReleaseType)}
                options={RELEASE_TYPES.map((v) => ({ value: v, label: t(`xUpload.types.${v}`) }))}
              />
            </Field>
            <Field label={t('xUpload.genre')} error={show(errors.genre)}>
              <Select
                value={genreId}
                onValueChange={setGenreId}
                placeholder={t('xUpload.choose')}
                options={genreOptions}
              />
            </Field>
            <Field label={t('xUpload.language')} error={show(errors.language)}>
              <Select
                value={language}
                onValueChange={(v) => setLanguage(v as Lang)}
                placeholder={t('xUpload.choose')}
                options={RELEASE_LANGUAGES.map((v) => ({
                  value: v,
                  label: t(`xUpload.langs.${v}`),
                }))}
              />
            </Field>
            <Field
              label={t('xUpload.date')}
              optionalLabel={t('xUpload.optional')}
              hint={t('xUpload.dateHint')}
            >
              <DateInput value={date} onChange={setDate} />
            </Field>
            <Field
              className="sm:col-span-2"
              label={t('xUpload.copyright')}
              optionalLabel={t('xUpload.optional')}
            >
              <Input
                value={copyright}
                maxLength={200}
                placeholder="℗ 2026 …"
                onChange={(e) => setCopyright(e.target.value)}
              />
            </Field>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="flex flex-col gap-4">
            <label className="flex cursor-pointer items-start gap-3 text-sm text-fg">
              <Checkbox
                className="mt-0.5"
                checked={rights}
                onCheckedChange={(v) => setRights(v === true)}
              />
              {t('xUpload.rights')}
            </label>
            {show(errors.rights) && (
              <p role="alert" className="text-xs text-red-400">
                {errors.rights}
              </p>
            )}
            <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-end">
              {uploading && (
                <span className="flex items-center gap-2 text-sm text-fg-muted">
                  <Loader2 className="size-4 animate-spin" /> {t('xUpload.uploading')}
                </span>
              )}
              <Button size="lg" disabled={submitting || uploading} onClick={() => void submit()}>
                <Send /> {submitting ? t('xUpload.submitting') : t('xUpload.submit')}
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}

/** Yuborilgan reliz: audio tayyor bo'lguncha kuzatiladi, keyin moderatsiya ruxsati bor xodim shu yerda chiqaradi. */
function Submitted({ result, onAnother }: { result: ReleaseSubmitResult; onAnother: () => void }) {
  const { t } = useT();
  const { can } = useSession();
  const api = releaseUploadApi();
  const moderator = can('moderation.review');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ['admin-release', result.release.id],
    queryFn: () => api.release(result.release.id),
    initialData: result.release,
    initialDataUpdatedAt: 0,
    refetchInterval: (query) =>
      query.state.data && audioState(query.state.data) === 'processing' ? 4000 : false,
  });
  const state = audioState(q.data);
  const publish = async () => {
    setBusy(true);
    try {
      setStatus(await api.publish(result.moderationItemId));
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="mx-auto max-w-2xl">
      <CardBody className="flex flex-col gap-5 py-8">
        <div className="flex flex-col items-center gap-2 text-center">
          <CheckCircle2 className="size-10 text-emerald-400" />
          <h1 className="text-xl font-bold text-fg">{t('xUpload.done.title')}</h1>
          <p className="text-fg-muted">
            {[q.data.title, q.data.primaryArtist?.name].filter(Boolean).join(' · ')}
          </p>
        </div>
        <ul className="divide-y divide-line rounded-xl border border-line">
          {q.data.tracks.map((x) => {
            const s = audioState({ tracks: [x] });
            return (
              <li key={x.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="truncate text-fg">{x.title}</span>
                <Badge dot tone={s === 'ready' ? 'success' : s === 'failed' ? 'danger' : 'warning'}>
                  {t(`xUpload.done.track.${s}`)}
                </Badge>
              </li>
            );
          })}
        </ul>
        <div aria-live="polite">
          {q.isError && <Callout tone="danger">{errorText(q.error, t)}</Callout>}
          {status ? (
            <Callout tone="success">
              {t(status === 'scheduled' ? 'xUpload.done.scheduled' : 'xUpload.done.published')}
            </Callout>
          ) : (
            <Callout
              tone={state === 'failed' ? 'danger' : state === 'ready' ? 'success' : 'info'}
              icon={state === 'processing' ? <Loader2 className="animate-spin" /> : undefined}
            >
              {state === 'ready' && !moderator
                ? t('xUpload.done.needModerator')
                : t(`xUpload.done.${state}`)}
            </Callout>
          )}
        </div>
        <div className="flex flex-col justify-center gap-2 sm:flex-row">
          {moderator && !status && (
            <Button disabled={state !== 'ready' || busy} onClick={() => void publish()}>
              {t('xUpload.done.publish')}
            </Button>
          )}
          {moderator && !status && (
            <Button variant="secondary" asChild>
              <Link href="/moderation">{t('xUpload.done.moderation')}</Link>
            </Button>
          )}
          <Button variant={status ? 'primary' : 'ghost'} onClick={onAnother}>
            <Plus /> {t('xUpload.done.another')}
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
