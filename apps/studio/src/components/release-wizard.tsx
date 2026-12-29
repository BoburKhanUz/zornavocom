'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Building2,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Copy,
  Disc,
  Disc3,
  ImagePlus,
  Loader2,
  Plus,
  Trash2,
  Upload,
  UserRound,
  X,
} from 'lucide-react';
import {
  COVER_MIN_SIZE,
  COVER_RECOMMENDED_SIZE,
  CREDIT_ROLES,
  RELEASE_TYPES,
  isrcSchema,
  latnToCyrl,
  releaseInputSchema,
  type Credit,
  type CreditRole,
  type ReleaseDetail,
  type ReleaseDraft,
  type ReleaseInput,
  type ReleaseType,
  OQIM_ACTIVITIES,
  type OqimActivity,
  formatTime,
} from '@zornavo/shared';
import {
  Avatar,
  Button,
  Callout,
  Card,
  CardBody,
  Checkbox,
  Dialog,
  DialogContent,
  Field,
  FileDrop,
  Input,
  Label,
  PageHeader,
  Select,
  Stepper,
  Switch,
  UploadRow,
  cn,
  formatBytes,
  formatDate,
  formatDuration,
  formatDateTime,
  readAudioDuration,
  readImageSize,
  type Step,
  toast,
  DateInput,
  todayIn,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { publisherOptions } from '@/lib/permissions';
import { errorMessage, getApi } from '@/lib/api';
import { studioUpload } from '@/lib/upload';
import { FeaturedArtistsField, withoutArtist, type FeaturedArtist } from './featured-artists';
import { useSession } from './session';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';

type Lang = ReleaseInput['language'];
const LANGS: Lang[] = ['uz', 'ru', 'en', 'tg', 'kk', 'tr', 'other'];

interface TrackState {
  localId: string;
  title: string;
  version: string;
  explicit: boolean;
  isrc: string;
  language: Lang;
  credits: Credit[];
  uploadId: string | null;
  fileName: string;
  size: number;
  durationSec: number | null;
  /** Ixtiyoriy oqim teglari (≤ 3 tadan). Eski qoralamalarda bo'lmasligi mumkin. */
  moodIds?: string[];
  activities?: OqimActivity[];
  /** Ishtirokchi (feat.) sanʼatkorlar, tartibi bilan. Eski qoralamalarda boʻlmasligi mumkin. */
  featured?: FeaturedArtist[];
}

interface WizardState {
  id: string;
  type: ReleaseType | null;
  artistId: string | null;
  /** null — mustaqil reliz; aks holda leybl id */
  publisherLabelId: string | null;
  title: string;
  genreId: string;
  secondaryGenreId: string;
  language: Lang | '';
  copyrightLine: string;
  upc: string;
  cover: {
    uploadId: string | null;
    previewUrl: string | null;
    width: number;
    height: number;
    name: string;
  } | null;
  tracks: TrackState[];
  scheduleMode: 'asap' | 'date';
  releaseDate: string;
  agree: boolean;
}

interface UploadInfo {
  status: 'uploading' | 'done' | 'error';
  progress: number;
}

const STORAGE_KEY = 'zn.wizard.draft';
const uid = () => Math.random().toString(36).slice(2, 10);
/** Bugungi sana platforma vaqti (Asia/Tashkent) bo'yicha — UTC yoki brauzer mintaqasi emas. */
const today = () => todayIn();

const SERVER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Wizard holati serverdagi relizdan ochilganmi (qoralamani davom ettirish yoki rad etilganini tuzatish). */
export const isServerDraft = (id: string) => SERVER_ID.test(id);

/** Serverdagi reliz (qoralama yoki rad etilgan) → wizard holati. Muqova o'lchami server tomonda tekshirilgan. */
export function stateFromRelease(r: ReleaseDetail): WizardState {
  const langs = LANGS as string[];
  const lang = (v: string | null): Lang | '' => (v && langs.includes(v) ? (v as Lang) : '');
  const future = r.releaseAt ? new Date(r.releaseAt).getTime() > Date.now() : false;
  return {
    id: r.id,
    type: r.type,
    artistId: r.primaryArtist.id,
    publisherLabelId: r.publisherLabel?.id ?? null,
    title: r.title,
    genreId: r.genreId ?? '',
    secondaryGenreId: '',
    language: lang(r.language),
    copyrightLine: r.copyrightLine ?? '',
    upc: r.upc ?? '',
    cover: r.cover
      ? {
          uploadId: r.cover.uploadId,
          previewUrl: r.cover.url,
          width: COVER_MIN_SIZE,
          height: COVER_MIN_SIZE,
          name: '',
        }
      : null,
    tracks: r.tracks.map((tr) => ({
      localId: tr.id,
      title: tr.title,
      version: tr.version ?? '',
      explicit: tr.explicit,
      isrc: tr.isrc ?? '',
      language: (lang(tr.language) || lang(r.language) || 'uz') as Lang,
      credits: tr.credits.map((c) => ({
        role: c.role,
        name: c.name,
        ...(c.artistId ? { artistId: c.artistId } : {}),
      })),
      uploadId: tr.audio?.uploadId ?? null,
      fileName: tr.audio?.fileName ?? tr.title,
      size: 0,
      durationSec: tr.durationMs ? Math.round(tr.durationMs / 1000) : null,
      moodIds: tr.moodIds ?? [],
      activities: tr.activities ?? [],
      ...(tr.featuredArtists ? { featured: tr.featuredArtists } : {}),
    })),
    scheduleMode: future ? 'date' : 'asap',
    releaseDate: future && r.releaseDate ? r.releaseDate : '',
    agree: false,
  };
}

/** I-5: avtomatik saqlanadigan qoralama — til, muqova, mualliflik qatori, UPC va treklar bilan (faqat tur/nom emas). */
export function draftFromState(
  s: WizardState,
  publisherLabelId: string | null,
  updatedAt: string,
): ReleaseDraft {
  return {
    id: s.id,
    updatedAt,
    title: s.title,
    type: s.type ?? undefined,
    genreId: s.genreId || undefined,
    primaryArtistId: s.artistId ?? undefined,
    publisherLabelId,
    language: s.language || undefined,
    coverUploadId: s.cover?.uploadId ?? undefined,
    copyrightLine: s.copyrightLine,
    upc: s.upc,
    tracks: s.tracks.map((tr) => ({
      id: tr.localId,
      title: tr.title,
      version: tr.version || undefined,
      audioUploadId: tr.uploadId ?? undefined,
      durationSec: tr.durationSec ?? undefined,
      explicit: tr.explicit,
      isrc: tr.isrc || undefined,
      language: tr.language,
      credits: tr.credits,
      moodIds: tr.moodIds ?? [],
      activities: tr.activities ?? [],
      ...(tr.featured ? { featuredArtists: withoutArtist(tr.featured, s.artistId) } : {}),
    })),
  };
}

function emptyState(artistId: string | null, publisherLabelId: string | null = null): WizardState {
  return {
    id: `draft_${uid()}`,
    type: null,
    artistId,
    publisherLabelId,
    title: '',
    genreId: '',
    secondaryGenreId: '',
    language: '',
    copyrightLine: '',
    upc: '',
    cover: null,
    tracks: [],
    scheduleMode: 'asap',
    releaseDate: '',
    agree: false,
  };
}

type ErrKey = keyof typeof import('@/messages/uz').uz.wizard.errors;

/** Har bir qadam uchun xatolar (xato kalitlari). */
function validate(
  s: WizardState,
  needArtist: boolean,
  uploads: Record<string, UploadInfo>,
  publishers: (string | null)[],
): Record<number, ErrKey[]> {
  const e: Record<number, ErrKey[]> = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  if (!s.type) e[0].push('type');
  if (!needArtist && !publishers.includes(s.publisherLabelId ?? null)) e[0].push('publisher');
  if (needArtist && !s.artistId) e[0].push('artist');
  if (!s.title.trim()) e[1].push('title');
  if (!s.genreId) e[1].push('genre');
  if (!s.language) e[1].push('language');
  if (!s.cover?.uploadId || s.cover.width < COVER_MIN_SIZE || s.cover.width !== s.cover.height)
    e[2].push('cover');
  if (
    !s.tracks.length ||
    s.tracks.some((t) => !t.uploadId || uploads[t.localId]?.status === 'uploading')
  )
    e[3].push('tracks');
  if (s.tracks.some((t) => !t.title.trim())) e[3].push('trackTitle');
  if (s.tracks.some((t) => t.isrc && !isrcSchema.safeParse(t.isrc).success)) e[3].push('isrc');
  if (!s.tracks.length || s.tracks.some((t) => !t.credits.some((c) => c.name.trim())))
    e[4].push('credits');
  if (s.scheduleMode === 'date' && !s.releaseDate) e[5].push('date');
  if (s.scheduleMode === 'date' && s.releaseDate && s.releaseDate < today()) e[5].push('datePast');
  if (!s.agree) e[6].push('agree');
  return e;
}

export function ReleaseWizard() {
  const { t, locale } = useT();
  const { mode, ctx, can, permCtx } = useSession();
  const publishers = useMemo(() => publisherOptions(permCtx), [permCtx]);
  const memberships = (ctx.artist?.labels ?? []).filter((m) => m.status === 'active');
  const api = getApi();
  const qc = useQueryClient();
  const needArtist = mode === 'label';
  const genres = useQuery({ queryKey: ['genres'], queryFn: () => api.genres() });
  const moods = useQuery({ queryKey: ['moods'], queryFn: () => api.moods() });
  const roster = useQuery({
    queryKey: ['roster'],
    queryFn: () => api.roster(),
    enabled: needArtist,
  });
  const [s, setS] = useState<WizardState>(() =>
    mode === 'artist'
      ? emptyState(ctx.artist?.id ?? null)
      : emptyState(null, ctx.label?.id ?? null),
  );
  const [step, setStep] = useState(0);
  const [visited, setVisited] = useState<Set<number>>(new Set([0]));
  const [attempted, setAttempted] = useState<Set<number>>(new Set());
  const [uploads, setUploads] = useState<Record<string, UploadInfo>>({});
  const [coverUpload, setCoverUpload] = useState<UploadInfo | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [save, setSave] = useState<{ status: 'idle' | 'saving' | 'saved' | 'error'; at?: string }>({
    status: 'idle',
  });
  const [restore, setRestore] = useState<WizardState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const fromId = useSearchParams().get('from');
  const editing = isServerDraft(s.id);
  const source = useQuery({
    queryKey: ['release', fromId],
    queryFn: () => api.getRelease(fromId!),
    enabled: !!fromId && isServerDraft(fromId),
    retry: false,
  });
  const loadedFrom = useRef<string | null>(null);
  useEffect(() => {
    if (!source.data || loadedFrom.current === source.data.id) return;
    loadedFrom.current = source.data.id;
    if (!source.data.editable) return;
    setRestore(null);
    setS(stateFromRelease(source.data));
    setVisited(new Set([0, 1, 2, 3, 4, 5, 6]));
  }, [source.data]);
  const [done, setDone] = useState(false);
  const files = useRef(new Map<string, File>());
  const controllers = useRef(new Map<string, AbortController>());
  const dirty = useRef(false);

  const update = useCallback(
    (patch: Partial<WizardState> | ((p: WizardState) => Partial<WizardState>)) => {
      dirty.current = true;
      setS((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));
    },
    [],
  );
  const updateTrack = (id: string, patch: Partial<TrackState>) =>
    update((p) => ({
      tracks: p.tracks.map((tr) => (tr.localId === id ? { ...tr, ...patch } : tr)),
    }));

  // Saqlangan qoralamani tiklash taklifi
  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get('from')) return;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as WizardState & { savedAt: string };
      if (d.title || d.tracks?.length || d.type) setRestore(d);
    } catch {
      /* e'tiborsiz */
    }
  }, []);

  // Avtomatik saqlash (1,2 s kechikish bilan)
  useEffect(() => {
    if (!dirty.current || done) return;
    const id = setTimeout(async () => {
      setSave({ status: 'saving' });
      const persisted = {
        ...s,
        cover: s.cover ? { ...s.cover, previewUrl: null } : null,
        savedAt: new Date().toISOString(),
      };
      try {
        // Serverdagi relizni tahrirlashda lokal nusxa yozilmaydi (yangi qoralama ustidan yozib yubormaslik uchun).
        if (!isServerDraft(s.id)) localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
        await api.saveDraft(
          draftFromState(
            s,
            mode === 'label' ? (ctx.label?.id ?? null) : (s.publisherLabelId ?? null),
            persisted.savedAt,
          ),
        );
        setSave({ status: 'saved', at: new Date().toISOString() });
      } catch {
        setSave({ status: 'error' });
      }
    }, 1200);
    return () => clearTimeout(id);
  }, [s, api, done, mode, ctx.label?.id]);

  // Sahifani tark etishda ogohlantirish (yuklash davom etayotgan bo'lsa)
  useEffect(() => {
    const busy = Object.values(uploads).some((u) => u.status === 'uploading');
    if (!busy) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [uploads]);

  const errors = useMemo(
    () => validate(s, needArtist, uploads, publishers),
    [s, needArtist, uploads, publishers],
  );
  const stepIds = ['type', 'details', 'cover', 'tracks', 'credits', 'schedule', 'review'] as const;
  const steps: Step[] = stepIds.map((id, i) => ({
    id,
    label: t(`wizard.steps.${id}`),
    invalid: attempted.has(i) && errors[i].length > 0,
  }));
  const showErr = (i: number, k: ErrKey) =>
    attempted.has(i) && errors[i].includes(k) ? t(`wizard.errors.${k}`) : undefined;

  const go = (i: number) => {
    setStep(i);
    setVisited((v) => new Set(v).add(i));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const next = () => {
    setAttempted((a) => new Set(a).add(step));
    if (errors[step].length === 0) go(step + 1);
  };

  // ---------- Yuklashlar ----------
  const startTrackUpload = async (localId: string, file: File) => {
    controllers.current.get(localId)?.abort();
    const c = new AbortController();
    controllers.current.set(localId, c);
    setUploads((u) => ({ ...u, [localId]: { status: 'uploading', progress: 0 } }));
    try {
      const { uploadId } = await studioUpload({
        file,
        kind: 'audio',
        signal: c.signal,
        onProgress: (p) =>
          setUploads((u) => ({ ...u, [localId]: { status: 'uploading', progress: p } })),
      });
      setUploads((u) => ({ ...u, [localId]: { status: 'done', progress: 1 } }));
      updateTrack(localId, { uploadId });
    } catch (e) {
      if ((e as Error).name === 'AbortError') {
        update((p) => ({ tracks: p.tracks.filter((tr) => tr.localId !== localId) }));
        setUploads((u) => {
          const n = { ...u };
          delete n[localId];
          return n;
        });
      } else
        setUploads((u) => ({
          ...u,
          [localId]: { status: 'error', progress: u[localId]?.progress ?? 0 },
        }));
    }
  };

  const addFiles = async (list: File[]) => {
    const defaultCredits: Credit[] = [
      {
        role: 'performer',
        name:
          (needArtist
            ? roster.data?.find((a) => a.artistId === s.artistId)?.name
            : ctx.artist?.name) ?? '',
      },
    ];
    for (const file of list) {
      const localId = uid();
      files.current.set(localId, file);
      const duration = await readAudioDuration(file).catch(() => 0);
      const tr: TrackState = {
        localId,
        title: file.name
          .replace(/\.[^.]+$/, '')
          .replace(/[_-]+/g, ' ')
          .trim(),
        version: '',
        explicit: false,
        isrc: '',
        language: (s.language || 'uz') as Lang,
        credits: defaultCredits.map((c) => ({ ...c })),
        uploadId: null,
        fileName: file.name,
        size: file.size,
        durationSec: duration ? Math.round(duration) : null,
        moodIds: [],
        activities: [],
        featured: [],
      };
      update((p) => ({ tracks: [...p.tracks, tr] }));
      void startTrackUpload(localId, file);
    }
  };

  const onCover = async (list: File[]) => {
    const file = list[0];
    if (!file) return;
    setCoverError(null);
    let size: { width: number; height: number };
    try {
      size = await readImageSize(file);
    } catch {
      setCoverError(t('validation.invalid'));
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    update({
      cover: {
        uploadId: null,
        previewUrl,
        width: size.width,
        height: size.height,
        name: file.name,
      },
    });
    if (size.width !== size.height)
      return setCoverError(t('wizard.coverNotSquare', { w: size.width, h: size.height }));
    if (size.width < COVER_MIN_SIZE)
      return setCoverError(
        t('wizard.coverTooSmall', {
          w: size.width,
          h: size.height,
          size: COVER_MIN_SIZE,
        }),
      );
    setCoverUpload({ status: 'uploading', progress: 0 });
    try {
      const { uploadId } = await studioUpload({
        file,
        kind: 'cover',
        onProgress: (p) => setCoverUpload({ status: 'uploading', progress: p }),
      });
      setCoverUpload({ status: 'done', progress: 1 });
      update((p) => ({ cover: p.cover ? { ...p.cover, uploadId } : null }));
    } catch {
      setCoverUpload({ status: 'error', progress: 0 });
    }
  };

  const moveTrack = (i: number, d: -1 | 1) =>
    update((p) => {
      const tracks = [...p.tracks];
      const j = i + d;
      if (j < 0 || j >= tracks.length) return {};
      [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
      return { tracks };
    });

  const submit = async () => {
    setAttempted(new Set([0, 1, 2, 3, 4, 5, 6]));
    const firstBad = Object.entries(errors).find(([, v]) => v.length)?.[0];
    if (firstBad !== undefined) {
      if (Number(firstBad) !== 6) go(Number(firstBad));
      return;
    }
    const input: ReleaseInput = {
      type: s.type!,
      title: s.title.trim(),
      primaryArtistId: s.artistId ?? '',
      genreId: s.genreId,
      secondaryGenreId: s.secondaryGenreId || undefined,
      language: s.language as Lang,
      coverUploadId: s.cover!.uploadId!,
      releaseDate: s.scheduleMode === 'date' ? s.releaseDate : today(),
      copyrightLine: s.copyrightLine || undefined,
      upc: s.upc || undefined,
      publisherLabelId: mode === 'label' ? (ctx.label?.id ?? null) : (s.publisherLabelId ?? null),
      tracks: s.tracks.map((tr) => ({
        ...(isServerDraft(tr.localId) ? { id: tr.localId } : {}),
        title: tr.title.trim(),
        version: tr.version || undefined,
        audioUploadId: tr.uploadId!,
        durationSec: tr.durationSec ?? undefined,
        explicit: tr.explicit,
        isrc: tr.isrc || undefined,
        language: tr.language,
        credits: tr.credits.filter((c) => c.name.trim()),
        moodIds: tr.moodIds ?? [],
        activities: tr.activities ?? [],
        ...(tr.featured ? { featuredArtists: withoutArtist(tr.featured, s.artistId) } : {}),
      })),
    };
    // Mock ID'lar UUID emas — klient tomonda faqat bo'sh emasligini tekshiramiz (API to'liq tekshiradi)
    const parsed = releaseInputSchema
      .extend({ primaryArtistId: z.string().min(1) })
      .safeParse(input);
    if (!parsed.success) return;
    setSubmitting(true);
    try {
      await api.submitRelease(input, s.id);
      if (!isServerDraft(s.id)) localStorage.removeItem(STORAGE_KEY);
      await qc.invalidateQueries({ queryKey: ['releases'] });
      await qc.invalidateQueries({ queryKey: ['release', s.id] });
      setDone(true);
    } catch (e) {
      toast.error(errorMessage(t, e));
    } finally {
      setSubmitting(false);
    }
  };

  const allowedArtists = (roster.data ?? []).filter((a) => a.status === 'active');
  const canUpload = mode === 'artist' ? can('release.upload') : can('release.uploadOnBehalf');
  const localName = (g: {
    names: Record<'uz-Latn' | 'ru' | 'en', string> & { 'uz-Cyrl'?: string };
  }) =>
    locale === 'uz-Cyrl'
      ? (g.names['uz-Cyrl'] ?? latnToCyrl(g.names['uz-Latn']))
      : (g.names[locale] ?? g.names['uz-Latn']);
  const genreName = (id: string) => {
    const g = genres.data?.find((x) => x.id === id);
    return g
      ? locale === 'uz-Cyrl'
        ? (g.names['uz-Cyrl'] ?? latnToCyrl(g.names['uz-Latn']))
        : (g.names[locale] ?? g.names['uz-Latn'])
      : '—';
  };

  if (!canUpload) {
    return (
      <Callout tone="warning" title={t('releases.uploadBlocked')}>
        <Link href="/releases" className="font-semibold underline">
          {t('nav.releases')}
        </Link>
      </Callout>
    );
  }

  if (done) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardBody className="flex flex-col items-center py-12 text-center">
          <div className="mb-5 flex size-16 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
            <CheckCircle2 className="size-8" />
          </div>
          <h1 className="text-2xl font-bold text-fg">{t('wizard.submitted')}</h1>
          <p className="mt-2 max-w-md text-fg-muted">{t('wizard.submittedBody')}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-2">
            <Button asChild>
              <Link href="/releases">{t('nav.releases')}</Link>
            </Button>
            <Button variant="secondary" onClick={() => window.location.reload()}>
              <Plus /> {t('releases.new')}
            </Button>
          </div>
        </CardBody>
      </Card>
    );
  }

  const SaveIndicator = (
    <span className="flex items-center gap-1.5 text-xs text-fg-subtle" aria-live="polite">
      {save.status === 'saving' && (
        <>
          <Loader2 className="size-3.5 animate-spin" /> {t('wizard.autosaving')}
        </>
      )}
      {save.status === 'saved' && (
        <>
          <Cloud className="size-3.5 text-emerald-400" />{' '}
          {t('common.savedAt', { time: formatTime(save.at!) })}
        </>
      )}
      {save.status === 'error' && (
        <>
          <CloudOff className="size-3.5 text-red-400" /> {t('wizard.autosaveFailed')}
        </>
      )}
    </span>
  );

  return (
    <div className="pb-24 lg:pb-0">
      <PageHeader
        title={editing ? t('releaseEdit.title', { title: s.title || '…' }) : t('wizard.title')}
        breadcrumb={
          <Link href={editing ? `/releases/${s.id}` : '/releases'} className="hover:text-fg">
            {t('nav.releases')}
          </Link>
        }
        actions={SaveIndicator}
      />
      {source.data && !source.data.editable && (
        <Callout
          tone="warning"
          className="mb-4"
          icon={<AlertTriangle />}
          title={t('releaseEdit.notEditable')}
        >
          <Link href={`/releases/${source.data.id}`} className="font-semibold underline">
            {t('releaseEdit.openDetail')}
          </Link>
        </Callout>
      )}
      {editing && source.data?.status === 'rejected' && source.data.rejectionReason && (
        <Callout tone="danger" className="mb-4" title={t('releases.rejectedReason')}>
          {source.data.rejectionReason}
        </Callout>
      )}
      <div className="mb-6 rounded-xl border border-line bg-bg-raised px-2 py-2">
        <Stepper
          steps={steps}
          current={step}
          completed={new Set([...visited].filter((i) => errors[i].length === 0 && i !== step))}
          onStepClick={go}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardBody className="sm:p-6">
            {/* 1. Turi */}
            {step === 0 && (
              <div className="flex flex-col gap-6">
                {needArtist && (
                  <Field
                    label={t('wizard.chooseArtist')}
                    hint={t('wizard.chooseArtistHint')}
                    error={showErr(0, 'artist')}
                  >
                    <Select
                      disabled={editing}
                      value={s.artistId ?? undefined}
                      onValueChange={(v) => update({ artistId: v })}
                      placeholder={t('common.select')}
                      options={[
                        ...allowedArtists.map((a) => ({ value: a.artistId, label: a.name })),
                        ...(editing &&
                        source.data &&
                        !allowedArtists.some((a) => a.artistId === s.artistId)
                          ? [
                              {
                                value: source.data.primaryArtist.id,
                                label: source.data.primaryArtist.name,
                              },
                            ]
                          : []),
                      ]}
                    />
                  </Field>
                )}
                {!needArtist && memberships.length > 0 && (
                  <fieldset>
                    <legend className="mb-3 text-sm font-medium text-fg">
                      {t('publisher.wizardLabel')}
                    </legend>
                    <div
                      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
                      role="radiogroup"
                      aria-label={t('publisher.wizardLabel')}
                    >
                      {[null, ...memberships.map((m) => m.labelId)].map((id) => {
                        const m = memberships.find((x) => x.labelId === id);
                        const allowed = publishers.includes(id);
                        const sel = (s.publisherLabelId ?? null) === id;
                        return (
                          <button
                            key={id ?? 'independent'}
                            type="button"
                            role="radio"
                            aria-checked={sel}
                            aria-disabled={!allowed}
                            onClick={() => allowed && update({ publisherLabelId: id })}
                            className={cn(
                              'flex min-h-20 items-start gap-3 rounded-xl border p-4 text-left transition-colors',
                              sel ? 'border-accent bg-accent/[0.08]' : 'border-line-strong',
                              allowed
                                ? sel
                                  ? ''
                                  : 'hover:border-white/25 hover:bg-white/[0.02]'
                                : 'cursor-not-allowed opacity-50',
                            )}
                          >
                            <span
                              className={cn(
                                'flex size-9 shrink-0 items-center justify-center rounded-lg',
                                sel ? 'bg-accent text-accent-fg' : 'bg-white/5 text-fg-muted',
                              )}
                            >
                              {id ? (
                                <Building2 className="size-5" />
                              ) : (
                                <UserRound className="size-5" />
                              )}
                            </span>
                            <span className="min-w-0">
                              <span className="block font-semibold text-fg">
                                {m ? m.labelName : t('publisher.independent')}
                              </span>
                              <span className="block text-xs text-fg-subtle">
                                {!m
                                  ? t('publisher.independentHint')
                                  : allowed
                                    ? t('publisher.labelHint', { label: m.labelName })
                                    : t('publisher.noUploadRight', { label: m.labelName })}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {showErr(0, 'publisher') && (
                      <p role="alert" className="mt-2 text-xs text-red-400">
                        {showErr(0, 'publisher')}
                      </p>
                    )}
                  </fieldset>
                )}
                <fieldset>
                  <legend className="mb-3 text-sm font-medium text-fg">
                    {t('wizard.chooseType')}
                  </legend>
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="radiogroup">
                    {RELEASE_TYPES.map((rt) => {
                      const Icon =
                        rt === 'single'
                          ? Disc
                          : rt === 'album'
                            ? Disc3
                            : rt === 'ep'
                              ? Disc3
                              : Copy;
                      const sel = s.type === rt;
                      return (
                        <button
                          key={rt}
                          type="button"
                          role="radio"
                          aria-checked={sel}
                          onClick={() => update({ type: rt })}
                          className={cn(
                            'flex min-h-28 flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors',
                            sel
                              ? 'border-accent bg-accent/[0.08]'
                              : 'border-line-strong hover:border-white/25 hover:bg-white/[0.02]',
                          )}
                        >
                          <span
                            className={cn(
                              'flex size-9 items-center justify-center rounded-lg',
                              sel ? 'bg-accent text-accent-fg' : 'bg-white/5 text-fg-muted',
                            )}
                          >
                            <Icon className="size-5" />
                          </span>
                          <span className="font-semibold text-fg">{t(`releaseTypes.${rt}`)}</span>
                          <span className="text-xs text-fg-subtle">
                            {t(`releaseTypeHints.${rt}`)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {showErr(0, 'type') && (
                    <p role="alert" className="mt-2 text-xs text-red-400">
                      {showErr(0, 'type')}
                    </p>
                  )}
                </fieldset>
              </div>
            )}

            {/* 2. Ma'lumotlar */}
            {step === 1 && (
              <div className="grid gap-5 sm:grid-cols-2">
                <Field
                  className="sm:col-span-2"
                  label={t('wizard.releaseTitle')}
                  hint={t('wizard.releaseTitleHint')}
                  error={showErr(1, 'title')}
                >
                  <Input
                    value={s.title}
                    onChange={(e) => update({ title: e.target.value })}
                    maxLength={200}
                    autoFocus
                  />
                </Field>
                <Field label={t('wizard.genre')} error={showErr(1, 'genre')}>
                  <Select
                    value={s.genreId || undefined}
                    onValueChange={(v) => update({ genreId: v })}
                    placeholder={t('common.select')}
                    options={(genres.data ?? []).map((g) => ({
                      value: g.id,
                      label: genreName(g.id),
                    }))}
                  />
                </Field>
                <Field label={t('wizard.secondaryGenre')} optionalLabel={t('common.optional')}>
                  <Select
                    value={s.secondaryGenreId || undefined}
                    onValueChange={(v) => update({ secondaryGenreId: v })}
                    placeholder={t('common.select')}
                    options={(genres.data ?? [])
                      .filter((g) => g.id !== s.genreId)
                      .map((g) => ({ value: g.id, label: genreName(g.id) }))}
                  />
                </Field>
                <Field label={t('wizard.language')} error={showErr(1, 'language')}>
                  <Select
                    value={s.language || undefined}
                    onValueChange={(v) => update({ language: v as Lang })}
                    placeholder={t('common.select')}
                    options={LANGS.map((l) => ({ value: l, label: t(`languages.${l}`) }))}
                  />
                </Field>
                <Field
                  label={t('wizard.copyright')}
                  hint={t('wizard.copyrightHint')}
                  optionalLabel={t('common.optional')}
                >
                  <Input
                    value={s.copyrightLine}
                    onChange={(e) => update({ copyrightLine: e.target.value })}
                    maxLength={200}
                  />
                </Field>
                <Field label={t('wizard.upc')} optionalLabel={t('common.optional')}>
                  <Input
                    value={s.upc}
                    inputMode="numeric"
                    onChange={(e) =>
                      update({ upc: e.target.value.replace(/\D/g, '').slice(0, 13) })
                    }
                  />
                </Field>
              </div>
            )}

            {/* 3. Muqova */}
            {step === 2 && (
              <div className="flex flex-col gap-5 sm:flex-row">
                <div className="relative aspect-square w-full max-w-[280px] shrink-0 overflow-hidden rounded-xl border border-line bg-white/[0.03]">
                  {s.cover?.previewUrl ? (
                    <img src={s.cover.previewUrl} alt="" className="size-full object-cover" />
                  ) : (
                    <div className="flex size-full flex-col items-center justify-center gap-2 text-fg-subtle">
                      <ImagePlus className="size-10" />
                      <span className="text-xs">
                        {COVER_MIN_SIZE} × {COVER_MIN_SIZE}+
                      </span>
                    </div>
                  )}
                  {coverUpload?.status === 'uploading' && (
                    <div className="absolute inset-x-0 bottom-0 bg-black/70 px-3 py-2">
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/20">
                        <div
                          className="h-full bg-accent transition-[width]"
                          style={{ width: `${coverUpload.progress * 100}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-4">
                  <div>
                    <Label>{t('wizard.coverTitle')}</Label>
                    <p className="mt-1 text-sm text-fg-muted">
                      {t('wizard.coverReq', {
                        size: COVER_MIN_SIZE,
                        best: COVER_RECOMMENDED_SIZE,
                      })}
                    </p>
                  </div>
                  <FileDrop
                    kind="cover"
                    onFiles={onCover}
                    compact
                    title={s.cover ? t('upload.replace') : undefined}
                  />
                  {s.cover && !coverError && s.cover.width >= COVER_MIN_SIZE && (
                    <p className="flex items-center gap-1.5 text-sm text-emerald-400">
                      <CheckCircle2 className="size-4" />{' '}
                      {t('wizard.coverOk', { w: s.cover.width, h: s.cover.height })}
                    </p>
                  )}
                  {(coverError || showErr(2, 'cover')) && (
                    <p role="alert" className="text-sm text-red-400">
                      {coverError ?? showErr(2, 'cover')}
                    </p>
                  )}
                  {coverUpload?.status === 'error' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="self-start"
                      onClick={() => setCoverUpload(null)}
                    >
                      {t('upload.retry')}
                    </Button>
                  )}
                </div>
              </div>
            )}

            {/* 4. Treklar */}
            {step === 3 && (
              <div className="flex flex-col gap-4">
                <FileDrop kind="audio" multiple onFiles={addFiles} title={t('wizard.dropAudio')} />
                <p className="text-xs text-fg-subtle">{t('wizard.audioReq')}</p>
                {(showErr(3, 'tracks') || showErr(3, 'trackTitle') || showErr(3, 'isrc')) && (
                  <p role="alert" className="text-sm text-red-400">
                    {showErr(3, 'tracks') ?? showErr(3, 'trackTitle') ?? showErr(3, 'isrc')}
                  </p>
                )}
                <ol className="flex flex-col gap-3">
                  {s.tracks.map((tr, i) => {
                    const up = uploads[tr.localId];
                    return (
                      <li
                        key={tr.localId}
                        className="rounded-xl border border-line bg-bg p-3 sm:p-4"
                      >
                        <div className="mb-3 flex items-center gap-2">
                          <span className="tabular flex size-7 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-fg">
                            {i + 1}
                          </span>
                          <span className="flex-1 truncate text-sm font-semibold text-fg">
                            {tr.title || t('wizard.trackN', { n: i + 1 })}
                          </span>
                          {tr.durationSec ? (
                            <span className="tabular text-xs text-fg-subtle">
                              {formatDuration(tr.durationSec)}
                            </span>
                          ) : null}
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t('wizard.moveUp')}
                            disabled={i === 0}
                            onClick={() => moveTrack(i, -1)}
                          >
                            <ArrowUp />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t('wizard.moveDown')}
                            disabled={i === s.tracks.length - 1}
                            onClick={() => moveTrack(i, 1)}
                          >
                            <ArrowDown />
                          </Button>
                          <Button
                            variant="danger-ghost"
                            size="icon-sm"
                            aria-label={t('wizard.removeTrack')}
                            onClick={() => {
                              controllers.current.get(tr.localId)?.abort();
                              update((p) => ({
                                tracks: p.tracks.filter((x) => x.localId !== tr.localId),
                              }));
                            }}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                        <UploadRow
                          name={tr.fileName}
                          size={tr.size}
                          status={up?.status ?? (tr.uploadId ? 'done' : 'error')}
                          progress={up?.progress ?? (tr.uploadId ? 1 : 0)}
                          onRetry={() => {
                            const f = files.current.get(tr.localId);
                            if (f) void startTrackUpload(tr.localId, f);
                          }}
                          onCancel={() => controllers.current.get(tr.localId)?.abort()}
                        />
                        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <Field
                            className="sm:col-span-2"
                            label={t('wizard.trackTitle')}
                            error={
                              attempted.has(3) && !tr.title.trim()
                                ? t('wizard.errors.trackTitle')
                                : undefined
                            }
                          >
                            <Input
                              value={tr.title}
                              onChange={(e) => updateTrack(tr.localId, { title: e.target.value })}
                              maxLength={200}
                            />
                          </Field>
                          <Field label={t('wizard.version')} optionalLabel={t('common.optional')}>
                            <Input
                              value={tr.version}
                              placeholder={t('wizard.versionHint')}
                              onChange={(e) => updateTrack(tr.localId, { version: e.target.value })}
                              maxLength={80}
                            />
                          </Field>
                          <Field label={t('wizard.language')}>
                            <Select
                              value={tr.language}
                              onValueChange={(v) =>
                                updateTrack(tr.localId, { language: v as Lang })
                              }
                              options={LANGS.map((l) => ({ value: l, label: t(`languages.${l}`) }))}
                            />
                          </Field>
                          <Field
                            className="sm:col-span-2"
                            label={t('wizard.isrc')}
                            hint={t('wizard.isrcHint')}
                            optionalLabel={t('common.optional')}
                            error={
                              tr.isrc && !isrcSchema.safeParse(tr.isrc).success
                                ? t('wizard.errors.isrc')
                                : undefined
                            }
                          >
                            <Input
                              value={tr.isrc}
                              placeholder="UZ-ABC-26-00001"
                              onChange={(e) =>
                                updateTrack(tr.localId, {
                                  isrc: e.target.value.toUpperCase().slice(0, 15),
                                })
                              }
                            />
                          </Field>
                          <label className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 sm:col-span-2">
                            <span>
                              <span className="block text-sm font-medium text-fg">
                                {t('wizard.explicit')}
                              </span>
                              <span className="block text-xs text-fg-subtle">
                                {t('wizard.explicitHint')}
                              </span>
                            </span>
                            <Switch
                              checked={tr.explicit}
                              onCheckedChange={(v) => updateTrack(tr.localId, { explicit: v })}
                              aria-label={t('wizard.explicit')}
                            />
                          </label>
                          <TagChips
                            className="sm:col-span-2 lg:col-span-4"
                            label={t('wizard.moods')}
                            hint={t('wizard.moodsHint')}
                            options={(moods.data ?? []).map((m) => ({
                              value: m.id,
                              label: localName(m),
                            }))}
                            selected={tr.moodIds ?? []}
                            onChange={(v) => updateTrack(tr.localId, { moodIds: v })}
                          />
                          <TagChips
                            className="sm:col-span-2 lg:col-span-4"
                            label={t('wizard.activities')}
                            hint={t('wizard.activitiesHint')}
                            options={OQIM_ACTIVITIES.map((a) => ({
                              value: a,
                              label: t(`wizard.activity.${a}`),
                            }))}
                            selected={tr.activities ?? []}
                            onChange={(v) =>
                              updateTrack(tr.localId, { activities: v as OqimActivity[] })
                            }
                          />
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}

            {/* 5. Mualliflar */}
            {step === 4 && (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="max-w-xl text-sm text-fg-muted">{t('wizard.creditsHint')}</p>
                  {s.tracks.length > 1 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        update((p) => ({
                          tracks: p.tracks.map((tr) => ({
                            ...tr,
                            credits: p.tracks[0].credits.map((c) => ({ ...c })),
                          })),
                        }))
                      }
                    >
                      <Copy /> {t('wizard.copyCredits')}
                    </Button>
                  )}
                </div>
                {showErr(4, 'credits') && (
                  <p role="alert" className="text-sm text-red-400">
                    {showErr(4, 'credits')}
                  </p>
                )}
                {s.tracks.length === 0 && <Callout tone="info">{t('wizard.noTracks')}</Callout>}
                {s.tracks.map((tr, i) => (
                  <fieldset key={tr.localId} className="rounded-xl border border-line p-3 sm:p-4">
                    <legend className="px-1 text-sm font-semibold text-fg">
                      {i + 1}. {tr.title || t('wizard.trackN', { n: i + 1 })}
                    </legend>
                    <div className="flex flex-col gap-2">
                      {tr.credits.map((c, ci) => (
                        <div key={ci} className="flex flex-col gap-2 sm:flex-row">
                          <div className="sm:w-56">
                            <Select
                              aria-label={t('wizard.creditRole')}
                              value={c.role}
                              onValueChange={(v) =>
                                updateTrack(tr.localId, {
                                  credits: tr.credits.map((x, xi) =>
                                    xi === ci ? { ...x, role: v as CreditRole } : x,
                                  ),
                                })
                              }
                              options={CREDIT_ROLES.map((r) => ({
                                value: r,
                                label: t(`creditRoles.${r}`),
                              }))}
                            />
                          </div>
                          <div className="flex flex-1 gap-2">
                            <Input
                              aria-label={t('wizard.creditName')}
                              placeholder={t('wizard.creditName')}
                              value={c.name}
                              aria-invalid={attempted.has(4) && !c.name.trim() ? true : undefined}
                              onChange={(e) =>
                                updateTrack(tr.localId, {
                                  credits: tr.credits.map((x, xi) =>
                                    xi === ci ? { ...x, name: e.target.value } : x,
                                  ),
                                })
                              }
                            />
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={t('common.remove')}
                              disabled={tr.credits.length === 1}
                              onClick={() =>
                                updateTrack(tr.localId, {
                                  credits: tr.credits.filter((_, xi) => xi !== ci),
                                })
                              }
                            >
                              <X />
                            </Button>
                          </div>
                        </div>
                      ))}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="self-start"
                        onClick={() =>
                          updateTrack(tr.localId, {
                            credits: [
                              ...tr.credits,
                              {
                                role: tr.credits.some((x) => x.role === 'lyricist')
                                  ? 'composer'
                                  : 'lyricist',
                                name: '',
                              },
                            ],
                          })
                        }
                      >
                        <Plus /> {t('wizard.addCredit')}
                      </Button>
                    </div>
                    <FeaturedArtistsField
                      className="mt-4 border-t border-line pt-4"
                      value={withoutArtist(tr.featured ?? [], s.artistId)}
                      primaryArtistId={s.artistId}
                      onChange={(featured) => updateTrack(tr.localId, { featured })}
                    />
                  </fieldset>
                ))}
              </div>
            )}

            {/* 6. Reliz sanasi */}
            {step === 5 && (
              <fieldset className="flex flex-col gap-3">
                <legend className="mb-3 text-sm font-medium text-fg">
                  {t('wizard.scheduleTitle')}
                </legend>
                {(['asap', 'date'] as const).map((m) => (
                  <label
                    key={m}
                    className={cn(
                      'flex cursor-pointer gap-3 rounded-xl border p-4 transition-colors',
                      s.scheduleMode === m
                        ? 'border-accent bg-accent/[0.06]'
                        : 'border-line-strong hover:border-white/25',
                    )}
                  >
                    <input
                      type="radio"
                      name="schedule"
                      checked={s.scheduleMode === m}
                      onChange={() => update({ scheduleMode: m })}
                      className="mt-1 accent-[#facc15]"
                    />
                    <span className="flex-1">
                      <span className="block font-semibold text-fg">
                        {m === 'asap' ? t('wizard.asap') : t('wizard.onDate')}
                      </span>
                      <span className="block text-sm text-fg-muted">
                        {m === 'asap' ? t('wizard.asapHint') : t('wizard.onDateHint')}
                      </span>
                      {m === 'date' && s.scheduleMode === 'date' && (
                        <Field
                          className="mt-3 max-w-xs"
                          label={t('wizard.releaseDate')}
                          error={showErr(5, 'date') ?? showErr(5, 'datePast')}
                        >
                          <DateInput
                            min={today()}
                            value={s.releaseDate}
                            onChange={(v) => update({ releaseDate: v })}
                          />
                        </Field>
                      )}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}

            {/* 7. Tekshirish */}
            {step === 6 && (
              <div className="flex flex-col gap-5">
                <div>
                  <h2 className="text-lg font-semibold text-fg">{t('wizard.reviewTitle')}</h2>
                  <p className="mt-1 text-sm text-fg-muted">{t('wizard.reviewHint')}</p>
                </div>
                {Object.entries(errors)
                  .filter(([k, v]) => Number(k) < 6 && v.length)
                  .map(([k, v]) => (
                    <Callout key={k} tone="warning" title={steps[Number(k)].label}>
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        {v.map((e) => t(`wizard.errors.${e}`)).join(' · ')}
                        <button
                          type="button"
                          onClick={() => go(Number(k))}
                          className="font-semibold text-amber-200 underline"
                        >
                          {t('wizard.edit')}
                        </button>
                      </span>
                    </Callout>
                  ))}
                <div className="flex flex-col gap-4 rounded-xl border border-line p-4 sm:flex-row">
                  {s.cover?.previewUrl ? (
                    <img
                      src={s.cover.previewUrl}
                      alt=""
                      className="size-32 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <Avatar name={s.title || '?'} square size={128} />
                  )}
                  <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-2 text-sm">
                    {[
                      [t('wizard.releaseTitle'), s.title || '—'],
                      [t('releases.colType'), s.type ? t(`releaseTypes.${s.type}`) : '—'],
                      [t('wizard.genre'), s.genreId ? genreName(s.genreId) : '—'],
                      [t('wizard.language'), s.language ? t(`languages.${s.language}`) : '—'],
                      [
                        t('wizard.releaseDate'),
                        s.scheduleMode === 'asap'
                          ? t('wizard.asap')
                          : formatDate(s.releaseDate, locale),
                      ],
                      [
                        t('releases.colTracks'),
                        t('wizard.tracksCount', { count: s.tracks.length }),
                      ],
                      [
                        t('publisher.column'),
                        mode === 'label'
                          ? (ctx.label?.name ?? '—')
                          : (memberships.find((m) => m.labelId === s.publisherLabelId)?.labelName ??
                            t('publisher.independent')),
                      ],
                    ].map(([k, v]) => (
                      <div key={k} className="min-w-0">
                        <dt className="text-xs text-fg-subtle">{k}</dt>
                        <dd className="truncate text-fg">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
                <ol className="divide-y divide-line rounded-xl border border-line">
                  {s.tracks.map((tr, i) => (
                    <li key={tr.localId} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                      <span className="tabular w-5 text-fg-subtle">{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-fg">
                          {tr.title}
                          {tr.version && <span className="text-fg-subtle"> ({tr.version})</span>}
                          {withoutArtist(tr.featured ?? [], s.artistId).map((a, fi) => (
                            <span key={a.id} className="font-normal text-fg-muted">
                              {fi ? ', ' : ' feat. '}
                              {a.name}
                            </span>
                          ))}
                          {tr.explicit && (
                            <span className="ml-2 rounded bg-white/15 px-1 text-[10px] font-bold text-fg">
                              E
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-xs text-fg-subtle">
                          {tr.credits
                            .filter((c) => c.name)
                            .map((c) => `${c.name} — ${t(`creditRoles.${c.role}`)}`)
                            .join(', ')}
                        </span>
                      </span>
                      <span className="tabular text-xs text-fg-subtle">
                        {tr.durationSec ? formatDuration(tr.durationSec) : formatBytes(tr.size)}
                      </span>
                    </li>
                  ))}
                </ol>
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-4">
                  <Checkbox
                    checked={s.agree}
                    onCheckedChange={(v) => update({ agree: v === true })}
                    className="mt-0.5"
                    aria-describedby="agree-err"
                  />
                  <span className="text-sm text-fg">{t('wizard.agreeRights')}</span>
                </label>
                {showErr(6, 'agree') && (
                  <p id="agree-err" role="alert" className="-mt-3 text-xs text-red-400">
                    {showErr(6, 'agree')}
                  </p>
                )}
              </div>
            )}
          </CardBody>
          {/* Desktop navigatsiya */}
          <div className="hidden items-center justify-between border-t border-line px-6 py-4 lg:flex">
            <Button variant="ghost" onClick={() => go(step - 1)} disabled={step === 0}>
              <ArrowLeft /> {t('common.back')}
            </Button>
            {step < 6 ? (
              <Button onClick={next}>
                {t('common.continue')} <ArrowRight />
              </Button>
            ) : (
              <Button onClick={submit} loading={submitting}>
                <Upload /> {t('wizard.submit')}
              </Button>
            )}
          </div>
        </Card>

        {/* Yon panel: xulosa */}
        <aside className="hidden xl:block">
          <Card className="sticky top-24">
            <CardBody>
              <div className="flex gap-3">
                {s.cover?.previewUrl ? (
                  <img
                    src={s.cover.previewUrl}
                    alt=""
                    className="size-16 rounded-md object-cover"
                  />
                ) : (
                  <div className="flex size-16 items-center justify-center rounded-md bg-white/5 text-fg-subtle">
                    <Disc3 className="size-6" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate font-semibold text-fg">
                    {s.title || t('wizard.releaseTitle')}
                  </p>
                  <p className="text-sm text-fg-muted">
                    {s.type ? t(`releaseTypes.${s.type}`) : '—'} ·{' '}
                    {t('wizard.tracksCount', { count: s.tracks.length })}
                  </p>
                </div>
              </div>
              <ul className="mt-5 flex flex-col gap-2 text-sm">
                {steps.slice(0, 6).map((st, i) => (
                  <li key={st.id} className="flex items-center gap-2">
                    {visited.has(i) && errors[i].length === 0 ? (
                      <Check className="size-4 text-emerald-400" />
                    ) : (
                      <span className="size-4 rounded-full border border-line-strong" aria-hidden />
                    )}
                    <button
                      type="button"
                      className={cn(
                        'hover:text-fg',
                        errors[i].length ? 'text-fg-muted' : 'text-fg',
                      )}
                      onClick={() => go(i)}
                    >
                      {st.label}
                    </button>
                  </li>
                ))}
              </ul>
              {save.at && (
                <p className="mt-5 text-xs text-fg-subtle">{formatDateTime(save.at, locale)}</p>
              )}
            </CardBody>
          </Card>
        </aside>
      </div>

      {/* Mobil pastki panel */}
      <div className="fixed inset-x-0 bottom-0 z-20 flex items-center gap-2 border-t border-line bg-bg/95 px-4 py-3 backdrop-blur lg:hidden">
        <Button
          variant="secondary"
          size="lg"
          className="flex-1"
          onClick={() => go(step - 1)}
          disabled={step === 0}
        >
          <ArrowLeft /> {t('common.back')}
        </Button>
        {step < 6 ? (
          <Button size="lg" className="flex-[2]" onClick={next}>
            {t('common.continue')} <ArrowRight />
          </Button>
        ) : (
          <Button size="lg" className="flex-[2]" onClick={submit} loading={submitting}>
            {t('wizard.submit')}
          </Button>
        )}
      </div>

      <Dialog open={!!restore} onOpenChange={(o) => !o && setRestore(null)}>
        <DialogContent
          title={t('wizard.restoreTitle')}
          description={
            restore
              ? t('wizard.restoreBody', {
                  date: formatDateTime(
                    (restore as WizardState & { savedAt?: string }).savedAt ?? null,
                    locale,
                  ),
                })
              : ''
          }
          closeLabel={t('common.close')}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  localStorage.removeItem(STORAGE_KEY);
                  setRestore(null);
                }}
              >
                {t('wizard.startOver')}
              </Button>
              <Button
                onClick={() => {
                  setS({
                    ...restore!,
                    cover: restore!.cover ? { ...restore!.cover, previewUrl: null } : null,
                  });
                  setRestore(null);
                }}
              >
                {t('wizard.restore')}
              </Button>
            </>
          }
        />
      </Dialog>
    </div>
  );
}

/** Ixtiyoriy teg chiplari (≤ 3): kayfiyat / mashg'ulot — tinglovchilar oqimi uchun. */
function TagChips({
  label,
  hint,
  options,
  selected,
  onChange,
  className,
}: {
  label: string;
  hint: string;
  options: { value: string; label: string }[];
  selected: string[];
  onChange(v: string[]): void;
  className?: string;
}) {
  const max = 3;
  return (
    <fieldset className={className}>
      <legend className="text-sm font-medium text-fg">{label}</legend>
      <p className="mb-2 text-xs text-fg-subtle">{hint}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = selected.includes(o.value);
          const disabled = !on && selected.length >= max;
          return (
            <button
              key={o.value}
              type="button"
              role="checkbox"
              aria-checked={on}
              disabled={disabled}
              onClick={() =>
                onChange(on ? selected.filter((x) => x !== o.value) : [...selected, o.value])
              }
              className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors disabled:opacity-40 ${on ? 'border-accent bg-accent/15 text-accent' : 'border-line text-fg-muted hover:border-line-strong hover:text-fg'}`}
            >
              {on && <Check className="size-3" aria-hidden />}
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
