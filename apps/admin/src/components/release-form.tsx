'use client';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ImageIcon, X } from 'lucide-react';
import {
  COVER_MIN_SIZE,
  RELEASE_LANGUAGES,
  RELEASE_TYPES,
  type ReleaseType,
} from '@zornavo/shared';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  DateInput,
  Field,
  FileDrop,
  Input,
  Select,
  UploadRow,
  cn,
  readImageSize,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { errorText } from '@/lib/api-ext/error-text';
import { gapsApi, type PickOption } from '@/lib/api-ext/gaps';
import { releaseUploadApi } from '@/lib/api-ext/release-upload';
import { EntityPicker } from './entity-picker';

/** "Qo'shiq qo'shish" va "Relizni tahrirlash" sahifalarining umumiy qismlari: ko'rinish va qoidalar bir xil. */

export type ReleaseLang = (typeof RELEASE_LANGUAGES)[number];

export interface ReleaseInfo {
  title: string;
  type: ReleaseType;
  genreId: string;
  language: ReleaseLang | '';
  date: string;
  copyright: string;
}
export interface TrackInfo {
  title: string;
  isrc: string;
  composer: string;
  lyricist: string;
  explicit: boolean;
  ai: boolean;
  /** Ishtirokchi (feat.) sanʼatkorlar. */
  featured: PickOption[];
}

/** Kompyuterda: chapda maydonlar, o'ngda muqova va saqlash (doim ko'rinib turadi). Telefonda — bitta ustun. */
export function ReleaseLayout({
  main,
  side,
  sideFirst,
}: {
  main: ReactNode;
  side: ReactNode;
  /** Telefonda yon ustun (muqova) tepada turadi. */
  sideFirst?: boolean;
}) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6">
      <div className="flex min-w-0 flex-col gap-4">{main}</div>
      <aside
        className={cn(
          'flex min-w-0 flex-col gap-4 lg:sticky lg:top-24',
          sideFirst && 'max-lg:order-first',
        )}
      >
        {side}
      </aside>
    </div>
  );
}

export function FormError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-xs text-red-400">
      {children}
    </p>
  );
}

export interface CoverState {
  file: File;
  uploadId: string | null;
  status: 'uploading' | 'done' | 'error';
  progress: number;
}

/** Rasm yuklash: muqova (kvadrat, kamida {@link COVER_MIN_SIZE}), sanʼatkorning profil va banner rasmi. */
export function useCoverUpload(kind: 'cover' | 'avatar' | 'banner' = 'cover') {
  const { t } = useT();
  const [cover, setCover] = useState<CoverState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const upload = async (file: File) => {
    setError(null);
    const { width, height } = await readImageSize(file).catch(() => ({ width: 0, height: 0 }));
    if (!width) {
      setError(t('xArtist.imageBad'));
      return;
    }
    if (kind === 'cover' && (width !== height || width < COVER_MIN_SIZE)) {
      setError(t('xUpload.errors.coverSize', { size: COVER_MIN_SIZE, w: width, h: height }));
      return;
    }
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setCover({
      file,
      uploadId: null,
      status: 'uploading',
      progress: 0,
    });
    const patch = (p: Partial<CoverState>) =>
      setCover((c) => (c?.file === file ? { ...c, ...p } : c));
    try {
      const uploadId = await releaseUploadApi().upload(
        kind,
        file,
        (progress) => patch({ progress }),
        ctl.signal,
      );
      patch({ status: 'done', uploadId, progress: 1 });
    } catch (e) {
      if (ctl.signal.aborted) return;
      patch({ status: 'error' });
      toast.error(errorText(e, t));
    }
  };
  const reset = () => {
    abort.current?.abort();
    setCover(null);
    setError(null);
  };
  return { cover, error, upload, reset };
}

/** Tanlangan fayl kichraytirilib canvas'ga chiziladi: fayldan havola yasalib sahifaga qo'yilmaydi. */
export function FilePreview({
  file,
  label,
  className,
  width = 640,
  height = 640,
}: {
  file: File;
  label: string;
  className?: string;
  width?: number;
  height?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    void createImageBitmap(file)
      .then((img) => {
        const g = live ? ref.current?.getContext('2d') : null;
        if (g) {
          g.imageSmoothingQuality = 'high';
          // Saytdagidek: ramkani to'ldiradi, ortig'i chetdan kesiladi
          const { width: w, height: h } = g.canvas;
          const k = Math.max(w / img.width, h / img.height);
          g.drawImage(
            img,
            (w - img.width * k) / 2,
            (h - img.height * k) / 2,
            img.width * k,
            img.height * k,
          );
        }
        img.close();
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [file]);
  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      role="img"
      aria-label={label}
      className={className}
    />
  );
}

export function CoverCard({
  state,
  currentUrl,
  error,
  disabled,
}: {
  state: ReturnType<typeof useCoverUpload>;
  /** Tahrirlashda — hozirgi muqova. */
  currentUrl?: string | null;
  error?: string;
  disabled?: boolean;
}) {
  const { t } = useT();
  const { cover, upload, reset } = state;
  const box =
    'mx-auto aspect-square w-full max-w-48 rounded-xl border border-line object-cover lg:max-w-none';
  return (
    <Card>
      <CardHeader
        title={t('xUpload.cover')}
        description={t('xUpload.coverHint', { size: COVER_MIN_SIZE })}
      />
      <CardBody className="flex flex-col gap-3">
        {cover ? (
          <FilePreview file={cover.file} label={t('xUpload.cover')} className={box} />
        ) : (
          currentUrl && <img src={currentUrl} alt={t('xUpload.cover')} className={box} />
        )}
        {cover && (
          <UploadRow
            icon={<ImageIcon className="size-4" />}
            name={cover.file.name}
            size={cover.file.size}
            status={cover.status}
            progress={cover.progress}
            onRetry={() => void upload(cover.file)}
            onRemove={disabled ? undefined : reset}
          />
        )}
        <FileDrop
          kind="cover"
          compact={!!cover || !!currentUrl}
          disabled={disabled}
          title={cover || currentUrl ? t('xUpload.coverChange') : undefined}
          onFiles={([f]) => f && void upload(f)}
        />
        <FormError>{state.error ?? error}</FormError>
      </CardBody>
    </Card>
  );
}

export function ReleaseInfoCard({
  value,
  onChange,
  errors = {},
  dateHint,
  dateRequired,
}: {
  value: ReleaseInfo;
  onChange: (p: Partial<ReleaseInfo>) => void;
  errors?: Partial<Record<keyof ReleaseInfo, string>>;
  dateHint?: string;
  dateRequired?: boolean;
}) {
  const { t, locale } = useT();
  const genres = useQuery({ queryKey: ['res', 'genres'], queryFn: () => getApi().list('genres') });
  const genreOptions = useMemo(
    () =>
      (genres.data ?? [])
        // Tahrirda relizning o'chirib qo'yilgan janri ham nomi bilan ko'rinadi
        .filter((g) => g.active || g.id === value.genreId)
        .map((g) => ({ value: g.id, label: g.names[locale] || g.names['uz-Latn'] })),
    [genres.data, locale, value.genreId],
  );
  return (
    <Card>
      <CardHeader title={t('xUpload.release')} />
      <CardBody className="grid gap-4 sm:grid-cols-2">
        <Field
          className="sm:col-span-2"
          label={t('xUpload.releaseTitle')}
          hint={t('xUpload.releaseTitleHint')}
          error={errors.title}
        >
          <Input
            value={value.title}
            maxLength={200}
            onChange={(e) => onChange({ title: e.target.value })}
          />
        </Field>
        <Field label={t('xUpload.type')} error={errors.type}>
          <Select
            value={value.type}
            onValueChange={(v) => onChange({ type: v as ReleaseType })}
            options={RELEASE_TYPES.map((v) => ({ value: v, label: t(`xUpload.types.${v}`) }))}
          />
        </Field>
        <Field label={t('xUpload.genre')} error={errors.genreId}>
          <Select
            value={value.genreId}
            onValueChange={(genreId) => onChange({ genreId })}
            placeholder={t('xUpload.choose')}
            options={genreOptions}
          />
        </Field>
        <Field label={t('xUpload.language')} error={errors.language}>
          <Select
            value={value.language}
            onValueChange={(v) => onChange({ language: v as ReleaseLang })}
            placeholder={t('xUpload.choose')}
            options={RELEASE_LANGUAGES.map((v) => ({ value: v, label: t(`xUpload.langs.${v}`) }))}
          />
        </Field>
        <Field
          label={t('xUpload.date')}
          optionalLabel={dateRequired ? undefined : t('xUpload.optional')}
          hint={dateHint ?? t('xUpload.dateHint')}
          error={errors.date}
        >
          <DateInput value={value.date} onChange={(date) => onChange({ date })} />
        </Field>
        <Field
          className="sm:col-span-2"
          label={t('xUpload.copyright')}
          optionalLabel={t('xUpload.optional')}
        >
          <Input
            value={value.copyright}
            maxLength={200}
            placeholder="℗ 2026 …"
            onChange={(e) => onChange({ copyright: e.target.value })}
          />
        </Field>
      </CardBody>
    </Card>
  );
}

/** API chegarasi (`adminReleaseUpdateSchema`). */
const FEATURED_MAX = 10;

/** Birga aytgan (duet, feat.) sanʼatkorlar: tanlanganlar chip koʻrinishida, ostida qidiruv. */
export function FeaturedPicker({
  value,
  onChange,
  mainArtistId,
  title,
  hint,
  label,
}: {
  value: PickOption[];
  onChange: (v: PickOption[]) => void;
  /** Asosiy sanʼatkor ishtirokchi qilib tanlanmaydi. */
  mainArtistId?: string;
  title: string;
  hint: string;
  label?: string;
}) {
  const { t } = useT();
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-fg">
        {title} <span className="font-normal text-fg-subtle">({t('xUpload.optional')})</span>
      </span>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {value.map((a) => (
            <li
              key={a.id}
              className="flex min-h-9 min-w-0 max-w-full items-center gap-1 rounded-lg border border-line-strong bg-bg pl-3 text-sm text-fg"
            >
              <span className="truncate">{a.name}</span>
              <button
                type="button"
                className="inline-flex size-9 shrink-0 items-center justify-center text-fg-subtle hover:text-fg"
                aria-label={t('xArtist.featuredRemove', { name: a.name })}
                onClick={() => onChange(value.filter((x) => x.id !== a.id))}
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {value.length < FEATURED_MAX && (
        <EntityPicker
          // Tanlangach maydon tozalanadi va keyingisini yozish mumkin
          key={value.length}
          kind="artist"
          value={null}
          onChange={(a) => a && onChange([...value, a])}
          search={gapsApi().searchArtists}
          exclude={[...(mainArtistId ? [mainArtistId] : []), ...value.map((a) => a.id)]}
          placeholder={t('xArtist.featuredAdd')}
          label={label ?? title}
        />
      )}
      <span className="text-xs text-fg-subtle">{hint}</span>
    </div>
  );
}

/** Birgalikdagi sanʼatkorlar roʻyxati oʻzgarsa, farqi har bir qoʻshiqqa tushadi; qoʻshiqning oʻz tanlovi saqlanadi. */
export function applyCoArtists(
  featured: PickOption[],
  before: PickOption[],
  after: PickOption[],
): PickOption[] {
  const removed = before.filter((b) => !after.some((a) => a.id === b.id)).map((b) => b.id);
  const added = after.filter(
    (a) => !before.some((b) => b.id === a.id) && !featured.some((f) => f.id === a.id),
  );
  return [...featured.filter((f) => !removed.includes(f.id)), ...added].slice(0, FEATURED_MAX);
}

/** Bitta qo'shiq maydonlari va tartib tugmalari. `children` — fayl qatori. */
export function TrackFields({
  index,
  count,
  value,
  onChange,
  onMove,
  errors,
  isrcRequired,
  mainArtistId,
  children,
}: {
  index: number;
  count: number;
  value: TrackInfo;
  onChange: (p: Partial<TrackInfo>) => void;
  onMove: (d: -1 | 1) => void;
  errors: { title?: string; isrc?: string };
  /** ISRC allaqachon berilgan: o'chirib bo'lmaydi. */
  isrcRequired?: boolean;
  /** Asosiy sanʼatkor ishtirokchi qilib tanlanmaydi. */
  mainArtistId?: string;
  children?: ReactNode;
}) {
  const { t } = useT();
  const text = (k: 'composer' | 'lyricist') => (
    <Field label={t(`xUpload.${k}`)} optionalLabel={t('xUpload.optional')}>
      <Input value={value[k]} maxLength={120} onChange={(e) => onChange({ [k]: e.target.value })} />
    </Field>
  );
  const check = (k: 'explicit' | 'ai', label: string) => (
    <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-fg-muted">
      <Checkbox checked={value[k]} onCheckedChange={(v) => onChange({ [k]: v === true })} />
      {label}
    </label>
  );
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line p-3 sm:p-4">
      {children}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={`${index + 1}. ${t('xUpload.trackTitle')}`} error={errors.title}>
          <Input
            value={value.title}
            maxLength={200}
            onChange={(e) => onChange({ title: e.target.value })}
          />
        </Field>
        <Field
          label="ISRC"
          optionalLabel={isrcRequired ? undefined : t('xUpload.optional')}
          hint={isrcRequired ? undefined : t('xUpload.isrcHint')}
          error={errors.isrc}
        >
          <Input
            value={value.isrc}
            maxLength={20}
            placeholder="UZ-XXX-26-00001"
            onChange={(e) => onChange({ isrc: e.target.value.toUpperCase() })}
          />
        </Field>
        <div className="sm:col-span-2">
          <FeaturedPicker
            value={value.featured}
            onChange={(featured) => onChange({ featured })}
            mainArtistId={mainArtistId}
            title={t('xArtist.featured')}
            hint={t('xArtist.featuredHint')}
            label={`${t('xArtist.featured')}: ${value.title || index + 1}`}
          />
        </div>
        {text('composer')}
        {text('lyricist')}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-x-5">
          {check('explicit', t('xUpload.explicit'))}
          {check('ai', t('xAi.track'))}
        </span>
        {count > 1 && (
          <span className="flex gap-1">
            <Button
              size="icon-sm"
              variant="ghost"
              disabled={index === 0}
              aria-label={`${t('xUpload.up')}: ${value.title}`}
              onClick={() => onMove(-1)}
            >
              <ArrowUp />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              disabled={index === count - 1}
              aria-label={`${t('xUpload.down')}: ${value.title}`}
              onClick={() => onMove(1)}
            >
              <ArrowDown />
            </Button>
          </span>
        )}
      </div>
    </div>
  );
}

export function moveItem<T>(list: T[], i: number, d: -1 | 1): T[] {
  const n = [...list];
  [n[i], n[i + d]] = [n[i + d]!, n[i]!];
  return n;
}

/** Saqlanmagan ish tasodifan yo'qolmasin (sahifani yopish/yangilash). */
export function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);
}
