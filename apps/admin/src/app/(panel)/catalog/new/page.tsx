'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Loader2, Plus, Send } from 'lucide-react';
import { isrcSchema, type ReleaseSubmitResult, type ReleaseType } from '@zornavo/shared';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  Field,
  FileDrop,
  Input,
  PageHeader,
  UploadRow,
  readAudioDuration,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { gapsApi, type PickOption } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { audioState, releaseTypeFor, releaseUploadApi } from '@/lib/api-ext/release-upload';
import { EntityPicker } from '@/components/entity-picker';
import {
  CoverCard,
  FeaturedPicker,
  FormError,
  ReleaseInfoCard,
  ReleaseLayout,
  TrackFields,
  applyCoArtists,
  moveItem,
  useCoverUpload,
  useUnsavedGuard,
  type ReleaseInfo,
  type ReleaseLang,
} from '@/components/release-form';
import { useSession } from '@/components/session';

interface TrackState {
  key: string;
  file: File;
  title: string;
  isrc: string;
  composer: string;
  lyricist: string;
  explicit: boolean;
  ai: boolean;
  featured: PickOption[];
  durationSec: number;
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
  const { t } = useT();
  const { can } = useSession();
  const api = releaseUploadApi();
  const [artist, setArtist] = useState<PickOption | null>(null);
  /** Birga aytganlar (duet): har bir qoʻshiqqa qoʻshiladi, qoʻshiqning oʻzida oʻzgartirsa boʻladi. */
  const [co, setCo] = useState<PickOption[]>([]);
  const [newArtist, setNewArtist] = useState<string | null>(null);
  const [newArtistAi, setNewArtistAi] = useState(false);
  const [creating, setCreating] = useState(false);
  const [info, setInfo] = useState<Omit<ReleaseInfo, 'type'>>({
    title: '',
    genreId: '',
    language: 'uz',
    date: '',
    copyright: '',
  });
  const [chosenType, setType] = useState<ReleaseType | null>(null);
  const coverState = useCoverUpload();
  const { cover } = coverState;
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
  // Yuklangan, lekin yuborilmagan ish tasodifan yo'qolmasin
  useUnsavedGuard(!result && (tracks.length > 0 || !!cover));

  const signalFor = (key: string) => {
    aborts.current.get(key)?.abort();
    const c = new AbortController();
    aborts.current.set(key, c);
    return c.signal;
  };
  const changeCo = (next: PickOption[]) => {
    setTracks((l) => l.map((x) => ({ ...x, featured: applyCoArtists(x.featured, co, next) })));
    setCo(next);
  };
  const changeArtist = (a: PickOption | null) => {
    setArtist(a);
    // Asosiy sanʼatkor bir vaqtda ishtirokchi boʻla olmaydi
    if (a) {
      setCo((l) => l.filter((x) => x.id !== a.id));
      setTracks((l) => l.map((x) => ({ ...x, featured: x.featured.filter((f) => f.id !== a.id) })));
    }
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
          featured: co,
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
  const createArtist = async () => {
    const name = newArtist?.trim();
    if (!name) return;
    setCreating(true);
    try {
      const a = await api.createArtist(name, newArtistAi);
      const created = { id: a.id, name: a.name };
      if (artist) changeCo([...co, created]);
      else changeArtist(created);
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
    title: info.title.trim() ? undefined : t('xUpload.errors.title'),
    genreId: info.genreId ? undefined : t('xUpload.errors.genre'),
    language: info.language ? undefined : t('xUpload.errors.language'),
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
          title: info.title.trim(),
          genreId: info.genreId,
          language: info.language as ReleaseLang,
          coverUploadId: cover!.uploadId!,
          releaseDate: info.date || null,
          copyrightLine: info.copyright.trim() || undefined,
          tracks: tracks.map((x) => ({
            title: x.title.trim(),
            explicit: x.explicit,
            ai: x.ai || undefined,
            isrc: x.isrc.trim() || undefined,
            durationSec: x.durationSec || undefined,
            audioUploadId: x.uploadId!,
            featuredArtistIds: x.featured.length ? x.featured.map((f) => f.id) : undefined,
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
      <ReleaseLayout
        main={
          <>
            <Card className="relative z-10">
              <CardHeader title={t('xUpload.artist')} />
              <CardBody className="flex flex-col gap-3">
                <EntityPicker
                  kind="artist"
                  value={artist}
                  onChange={changeArtist}
                  search={gapsApi().searchArtists}
                  placeholder={t('xUpload.artistSearch')}
                />
                <FormError>{show(errors.artist)}</FormError>
                {artist && (
                  <FeaturedPicker
                    value={co}
                    onChange={changeCo}
                    mainArtistId={artist.id}
                    title={t('xArtist.co')}
                    hint={t('xArtist.coHint')}
                  />
                )}
                {(!artist || co.length < 10) &&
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
                    <TrackFields
                      key={x.key}
                      index={i}
                      count={tracks.length}
                      value={x}
                      onChange={(p) => patchTrack(x.key, p)}
                      onMove={(d) => setTracks((l) => moveItem(l, i, d))}
                      errors={{ title: show(err.title), isrc: err.isrc }}
                      mainArtistId={artist?.id}
                    >
                      <UploadRow
                        name={x.file.name}
                        size={x.file.size}
                        status={x.status}
                        progress={x.progress}
                        onRetry={() => void uploadTrack(x.key, x.file)}
                        onRemove={() => removeTrack(x.key)}
                      />
                    </TrackFields>
                  );
                })}
                <FileDrop kind="audio" multiple compact={tracks.length > 0} onFiles={addTracks} />
                <FormError>{show(errors.tracks)}</FormError>
              </CardBody>
            </Card>

            <ReleaseInfoCard
              value={{ ...info, type }}
              onChange={({ type: v, ...p }) => {
                if (v) setType(v);
                setInfo((x) => ({ ...x, ...p }));
              }}
              errors={
                attempted
                  ? {
                      title: errors.title,
                      type: errors.type,
                      genreId: errors.genreId,
                      language: errors.language,
                    }
                  : {}
              }
            />
          </>
        }
        side={
          <>
            <CoverCard state={coverState} error={show(errors.cover)} />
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
                <FormError>{show(errors.rights)}</FormError>
                <div className="flex flex-col items-stretch gap-2">
                  {uploading && (
                    <span className="flex items-center gap-2 text-sm text-fg-muted">
                      <Loader2 className="size-4 animate-spin" /> {t('xUpload.uploading')}
                    </span>
                  )}
                  <Button
                    size="lg"
                    disabled={submitting || uploading}
                    onClick={() => void submit()}
                  >
                    <Send /> {submitting ? t('xUpload.submitting') : t('xUpload.submit')}
                  </Button>
                </div>
              </CardBody>
            </Card>
          </>
        }
      />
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
