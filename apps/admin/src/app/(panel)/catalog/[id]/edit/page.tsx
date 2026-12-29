'use client';
import { use, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Music2 } from 'lucide-react';
import { isrcSchema, type ReleaseDetail } from '@zornavo/shared';
import {
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  ErrorState,
  PageHeader,
  Skeleton,
  StatusBadge,
  cn,
  formatDuration,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import {
  formFromRelease,
  releasePatch,
  saveWhenCoverReady,
  type EditTrack,
} from '@/lib/api-ext/catalog-edit';
import { errorText } from '@/lib/api-ext/error-text';
import { releaseUploadApi } from '@/lib/api-ext/release-upload';
import { sharesOk } from '@/lib/roster';
import { RosterField } from '@/components/roster-field';
import { useSession } from '@/components/session';
import {
  CoverCard,
  ReleaseInfoCard,
  ReleaseLayout,
  TrackFields,
  moveItem,
  useCoverUpload,
  useUnsavedGuard,
} from '@/components/release-form';

export default function EditReleasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t } = useT();
  const q = useQuery({
    queryKey: ['admin-release', id],
    queryFn: () => releaseUploadApi().release(id),
    // Yozayotgan paytda fon yangilanishi formani almashtirmasin
    refetchOnWindowFocus: false,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  if (q.isError)
    return (
      <ErrorState
        title={t('xUpload.edit.notFound')}
        description={errorText(q.error, t)}
        onRetry={() => void q.refetch()}
      />
    );
  if (!q.data)
    return (
      <>
        <PageHeader title={t('xUpload.edit.title')} />
        <ReleaseLayout
          main={
            <>
              <Skeleton className="h-24 rounded-xl" />
              <Skeleton className="h-72 rounded-xl" />
              <Skeleton className="h-64 rounded-xl" />
            </>
          }
          sideFirst
          side={<Skeleton className="h-96 rounded-xl" />}
        />
      </>
    );
  return <EditRelease key={q.data.id} release={q.data} />;
}

function EditRelease({ release }: { release: ReleaseDetail }) {
  const { t } = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const [was] = useState(() => formFromRelease(release));
  const [info, setInfo] = useState(was.info);
  const [tracks, setTracks] = useState<EditTrack[]>(was.tracks);
  const [roster, setRoster] = useState(was.roster);
  const { can } = useSession();
  const cover = useCoverUpload();
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [focusTrack, setFocusTrack] = useState<string | null>(null);

  // Treklar ro'yxatidan kelganda o'sha qo'shiq ko'rsatiladi
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('track');
    if (!id) return;
    setFocusTrack(id);
    document.getElementById(`track-${id}`)?.scrollIntoView({ block: 'center' });
  }, []);

  const patch = releasePatch(
    was,
    { info, tracks, roster },
    cover.cover?.uploadId,
    can('royalty.approve'),
  );
  const coverBusy = !!cover.cover && cover.cover.status !== 'done';
  const cleared = !!was.info.date && !info.date;
  const dirty = Object.keys(patch).length > 0 || !!cover.cover || cleared;
  useUnsavedGuard(dirty);

  const trackError = (x: EditTrack) => {
    const had = was.tracks.find((o) => o.id === x.id)?.isrc;
    return {
      shares: !x.own || sharesOk(x.own) ? undefined : t('xUpload.fix'),
      title: x.title.trim() ? undefined : t('xUpload.errors.trackTitle'),
      isrc: !x.isrc.trim()
        ? had
          ? t('xUpload.edit.isrcEmpty')
          : undefined
        : isrcSchema.safeParse(x.isrc.trim()).success
          ? undefined
          : t('xUpload.errors.isrc'),
    };
  };
  const errors = {
    title: info.title.trim() ? undefined : t('xUpload.errors.title'),
    type:
      info.type === 'single' && was.info.type !== 'single' && tracks.length > 3
        ? t('xUpload.errors.single')
        : undefined,
    shares: sharesOk(roster) ? undefined : t('xUpload.fix'),
    date: cleared ? t('xUpload.edit.dateEmpty') : undefined,
  };
  const invalid =
    Object.values(errors).some(Boolean) ||
    tracks.some((x) => Object.values(trackError(x)).some(Boolean));

  const back = () => router.push('/catalog?tab=albums');
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveWhenCoverReady(() => releaseUploadApi().updateRelease(release.id, patch), {
        onWait: () => setWaiting(true),
      });
      await Promise.all(
        ['albums', 'tracks'].map((r) => qc.invalidateQueries({ queryKey: ['res', r] })),
      );
      toast.success(t('xUpload.edit.saved'));
      back();
    } catch (e) {
      setError(errorText(e, t));
      setBusy(false);
      setWaiting(false);
    }
  };

  const status = (
    <p className="text-sm text-fg-muted" aria-live="polite">
      {waiting
        ? t('xUpload.edit.coverWait')
        : cover.cover?.status === 'uploading'
          ? t('xUpload.uploading')
          : invalid
            ? t('xUpload.fix')
            : t(dirty ? 'xUpload.edit.dirty' : 'xUpload.edit.clean')}
    </p>
  );
  const out = release.status === 'published' || release.status === 'taken_down';

  return (
    <>
      <PageHeader
        breadcrumb={
          <button
            type="button"
            className="inline-flex min-h-9 items-center gap-1.5 hover:text-fg"
            onClick={() => (dirty ? setLeaving(true) : back())}
          >
            <ArrowLeft className="size-4" /> {t('xUpload.edit.back')}
          </button>
        }
        title={t('xUpload.edit.title')}
        description={t('xUpload.edit.subtitle')}
      />
      <ReleaseLayout
        main={
          <>
            <Card className="relative z-10">
              <CardBody className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-semibold text-fg">{t('xUpload.artist')}</h2>
                  <StatusBadge status={release.status} />
                </div>
                <RosterField
                  value={roster}
                  onChange={setRoster}
                  fixedMain
                  hint={`${t('xArtist.shareFuture')} ${t('xUpload.edit.artistHint')}`}
                />
              </CardBody>
            </Card>
            <ReleaseInfoCard
              value={info}
              onChange={(p) => setInfo((x) => ({ ...x, ...p }))}
              errors={errors}
              dateRequired={!!was.info.date}
              dateHint={
                out
                  ? t('xUpload.edit.dateOut')
                  : release.status === 'scheduled'
                    ? t('xUpload.edit.dateScheduled')
                    : undefined
              }
            />
            <Card>
              <CardHeader title={t('xUpload.tracks')} description={t('xUpload.edit.tracksHint')} />
              <CardBody className="flex flex-col gap-4">
                {tracks.map((x, i) => {
                  const src = release.tracks.find((o) => o.id === x.id);
                  return (
                    <div
                      key={x.id}
                      id={`track-${x.id}`}
                      className={cn('rounded-xl', focusTrack === x.id && 'ring-2 ring-accent/60')}
                    >
                      <TrackFields
                        index={i}
                        count={tracks.length}
                        value={x}
                        onChange={(p) =>
                          setTracks((l) => l.map((o) => (o.id === x.id ? { ...o, ...p } : o)))
                        }
                        onMove={(d) => setTracks((l) => moveItem(l, i, d))}
                        errors={trackError(x)}
                        common={roster}
                        fixedMain
                        isrcRequired={!!was.tracks.find((o) => o.id === x.id)?.isrc}
                      >
                        <p className="flex min-w-0 items-center gap-2 text-sm text-fg-muted">
                          <Music2 className="size-4 shrink-0" />
                          <span className="truncate">{src?.audio?.fileName ?? src?.title}</span>
                          {!!src?.durationMs && (
                            <span className="ml-auto shrink-0 tabular-nums">
                              {formatDuration(Math.round(src.durationMs / 1000))}
                            </span>
                          )}
                        </p>
                      </TrackFields>
                    </div>
                  );
                })}
              </CardBody>
            </Card>
          </>
        }
        sideFirst
        side={<CoverCard state={cover} currentUrl={release.cover?.url} disabled={busy} />}
      />
      {/* Saqlash har doim ko'z oldida: uzun albomda pastga tushib qidirilmaydi */}
      <div className="sticky bottom-0 z-20 -mx-4 -mb-6 mt-6 border-t border-line bg-bg px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-6 sm:px-6 lg:-mx-8 lg:-mb-8 lg:px-8">
        {error && (
          <Callout tone="danger" className="mb-3">
            {error}
          </Callout>
        )}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {status}
          <div className="flex gap-2">
            <Button
              className="flex-1 sm:flex-none"
              variant="secondary"
              disabled={busy}
              onClick={() => (dirty ? setLeaving(true) : back())}
            >
              {t('common.cancel')}
            </Button>
            <Button
              className="flex-1 sm:flex-none"
              disabled={busy || !dirty || invalid || coverBusy}
              onClick={() => void save()}
            >
              {busy && <Loader2 className="animate-spin" />} {t('common.save')}
            </Button>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title={t('xUpload.edit.leave')}
        description={t('xUpload.edit.leaveHint')}
        confirmLabel={t('xUpload.edit.leaveYes')}
        cancelLabel={t('xUpload.edit.stay')}
        onConfirm={back}
      />
    </>
  );
}
