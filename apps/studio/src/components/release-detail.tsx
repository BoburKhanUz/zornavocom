'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  FileClock,
  Flag,
  Globe2,
  Mic2,
  PieChart,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import {
  AVAILABILITY_MODES,
  STATS_RANGES,
  TAKEDOWN_REASONS,
  type ReleaseDetail,
  type StatsRange,
  type StudioTrack,
} from '@zornavo/shared';
import {
  Badge,
  BarList,
  Button,
  Card,
  CardBody,
  CardHeader,
  ChartSkeleton,
  Checkbox,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  KpiCard,
  Segmented,
  Select,
  StatusBadge,
  Textarea,
  TimeSeriesChart,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage, getApi } from '@/lib/api';
import { percentToBps, type TakedownInput } from '@/lib/api-gaps';
import { FeaturedArtistsField, sameArtists } from './featured-artists';

const SOURCE_KEYS = [
  'search',
  'recommendation',
  'playlist',
  'album',
  'artist',
  'radio',
  'chart',
  'library',
  'share',
  'other',
] as const;

const fmtDuration = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Relizni yangilagandan keyin kesh: batafsil + ro'yxat. */
function useReleaseCache(id: string) {
  const qc = useQueryClient();
  return (r?: ReleaseDetail) => {
    if (r) qc.setQueryData(['release', id], r);
    else void qc.invalidateQueries({ queryKey: ['release', id] });
    void qc.invalidateQueries({ queryKey: ['releases'] });
  };
}

// ---------------- Treklar ----------------

/** `splitsOwnerOnly` — tahrirlash huquqi bor, lekin daromad bo'linishini faqat huquq egasining egasi o'zgartiradi (API `SPLIT_OWNER_REQUIRED`). */
export function TracksCard({
  release,
  canSplits,
  splitsOwnerOnly = false,
  canLyrics,
  canRevise,
}: {
  release: ReleaseDetail;
  canSplits: boolean;
  splitsOwnerOnly?: boolean;
  canLyrics: boolean;
  canRevise: boolean;
}) {
  const { t, locale } = useT();
  const [splitsFor, setSplitsFor] = useState<StudioTrack | null>(null);
  const [reviseFor, setReviseFor] = useState<StudioTrack | null>(null);
  return (
    <Card>
      <CardHeader
        title={t('releaseDetail.tracksTitle')}
        description={t('wizard.tracksCount', { count: release.tracks.length })}
      />
      <CardBody className="pt-2">
        {splitsOwnerOnly && release.tracks.length > 0 && (
          <p
            className="mb-3 flex items-start gap-2 text-xs text-fg-subtle"
            data-testid="splits-owner-only"
          >
            <PieChart className="mt-0.5 size-3.5 shrink-0" aria-hidden />{' '}
            {t('releaseDetail.splitsOwnerOnly')}
          </p>
        )}
        {release.tracks.length === 0 ? (
          <p className="py-6 text-center text-sm text-fg-muted">{t('wizard.noTracks')}</p>
        ) : (
          <ol className="divide-y divide-line">
            {release.tracks.map((tr) => {
              const lyrics = tr.lyrics[0];
              const live = tr.status === 'published' || tr.status === 'scheduled';
              return (
                <li
                  key={tr.id}
                  className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 lg:flex-row lg:items-center"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="tabular w-6 shrink-0 text-right text-sm text-fg-subtle">
                      {tr.position}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-fg">
                        {tr.title}
                        {tr.version && <span className="text-fg-subtle"> ({tr.version})</span>}
                        {!!tr.featuredArtists?.length && (
                          <span className="font-normal text-fg-muted">
                            {' '}
                            feat. {tr.featuredArtists.map((a) => a.name).join(', ')}
                          </span>
                        )}
                        {tr.explicit && <Badge className="ml-2 h-5 px-1.5">E</Badge>}
                      </p>
                      <p className="truncate text-xs text-fg-subtle">
                        {fmtDuration(tr.durationMs)}
                        {tr.isrc && ` · ${tr.isrc}`}
                        {' · '}
                        {lyrics
                          ? lyrics.lineCount
                            ? t('releaseDetail.lyricsSynced', { count: lyrics.lineCount })
                            : t('releaseDetail.lyricsPlain')
                          : t('releaseDetail.lyricsNone')}
                        {tr.splits.length > 0 &&
                          ` · ${tr.splits.map((s) => `${s.holderName} ${formatPercent(s.shareBps / 10_000, locale, 2)}`).join(', ')}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5 pl-9 lg:pl-0">
                    <StatusBadge status={tr.status} />
                    {canLyrics && (
                      <Button variant="ghost" size="sm" asChild>
                        <Link href={`/lyrics?release=${release.id}&track=${tr.id}`}>
                          <Mic2 /> {t('releaseDetail.lyrics')}
                        </Link>
                      </Button>
                    )}
                    {canSplits && (
                      <Button variant="ghost" size="sm" onClick={() => setSplitsFor(tr)}>
                        <PieChart /> {t('releaseDetail.splits')}
                      </Button>
                    )}
                    {canRevise && live && (
                      <Button variant="ghost" size="sm" onClick={() => setReviseFor(tr)}>
                        <FileClock /> {t('releaseDetail.requestChange')}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </CardBody>
      {splitsFor && (
        <SplitsDialog release={release} track={splitsFor} onClose={() => setSplitsFor(null)} />
      )}
      {reviseFor && (
        <TrackRevisionDialog
          release={release}
          track={reviseFor}
          onClose={() => setReviseFor(null)}
        />
      )}
    </Card>
  );
}

// ---------------- Daromad bo'linishi ----------------

interface SplitRow {
  key: string;
  holderType: 'artist' | 'label';
  id: string;
  name: string;
  percent: string;
}

/** Huquq egalari variantlari: asosiy san'atkor, nashriyotchi leybl va mualliflar ro'yxatidagi platforma san'atkorlari. */
function holderOptions(release: ReleaseDetail, track: StudioTrack) {
  const opts = new Map<string, { holderType: 'artist' | 'label'; id: string; name: string }>();
  opts.set(`artist:${release.primaryArtist.id}`, {
    holderType: 'artist',
    id: release.primaryArtist.id,
    name: release.primaryArtist.name,
  });
  if (release.publisherLabel)
    opts.set(`label:${release.publisherLabel.id}`, {
      holderType: 'label',
      id: release.publisherLabel.id,
      name: release.publisherLabel.name,
    });
  for (const c of track.credits)
    if (c.artistId)
      opts.set(`artist:${c.artistId}`, { holderType: 'artist', id: c.artistId, name: c.name });
  for (const s of track.splits) {
    const id = s.artistId ?? s.labelId;
    if (id) opts.set(`${s.holderType}:${id}`, { holderType: s.holderType, id, name: s.holderName });
  }
  return [...opts.entries()].map(([key, v]) => ({ key, ...v }));
}

export function SplitsDialog({
  release,
  track,
  onClose,
}: {
  release: ReleaseDetail;
  track: StudioTrack;
  onClose: () => void;
}) {
  const { t, locale } = useT();
  const api = getApi();
  const cache = useReleaseCache(release.id);
  const options = useMemo(() => holderOptions(release, track), [release, track]);
  const initial: SplitRow[] = track.splits.length
    ? track.splits.map((s) => ({
        key: `${s.holderType}:${s.artistId ?? s.labelId}`,
        holderType: s.holderType,
        id: (s.artistId ?? s.labelId)!,
        name: s.holderName,
        percent: String(s.shareBps / 100),
      }))
    : [{ ...options[release.publisherLabel ? 1 : 0], percent: '100' }];
  const [rows, setRows] = useState<SplitRow[]>(initial);
  const total = rows.reduce((a, r) => a + (Number(r.percent.replace(',', '.')) || 0), 0);
  const dup = new Set(rows.map((r) => r.key)).size !== rows.length;
  const valid =
    rows.length > 0 &&
    !dup &&
    Math.abs(total - 100) < 0.005 &&
    rows.every((r) => Number(r.percent.replace(',', '.')) > 0);
  const save = useMutation({
    mutationFn: () => {
      const bps = percentToBps(rows.map((r) => Number(r.percent.replace(',', '.'))));
      return api.saveSplits(
        release.id,
        track.id,
        rows.map((r, i) =>
          r.holderType === 'artist'
            ? { holderType: 'artist' as const, artistId: r.id, shareBps: bps[i] }
            : { holderType: 'label' as const, labelId: r.id, shareBps: bps[i] },
        ),
      );
    },
    onSuccess: (r) => {
      cache(r);
      toast.success(t('releaseDetail.splitsSaved'));
      onClose();
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const unused = options.filter((o) => !rows.some((r) => r.key === o.key));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={t('releaseDetail.splitsTitle', { track: track.title })}
        description={t('releaseDetail.splitsHint')}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => save.mutate()} disabled={!valid} loading={save.isPending}>
              <Save /> {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {rows.map((r, i) => (
            <div key={i} className="flex items-end gap-2">
              <Field label={i === 0 ? t('releaseDetail.holder') : ''} className="min-w-0 flex-1">
                <Select
                  aria-label={t('releaseDetail.holder')}
                  value={r.key}
                  onValueChange={(k) => {
                    const o = options.find((x) => x.key === k);
                    if (o) setRows((rs) => rs.map((x, j) => (j === i ? { ...x, ...o } : x)));
                  }}
                  options={options.map((o) => ({
                    value: o.key,
                    label: `${o.name} · ${o.holderType === 'label' ? t('user.roleLabel') : t('user.roleArtist')}`,
                  }))}
                />
              </Field>
              <Field label={i === 0 ? t('releaseDetail.share') : ''} className="w-28">
                <Input
                  aria-label={t('releaseDetail.share')}
                  inputMode="decimal"
                  value={r.percent}
                  onChange={(e) =>
                    setRows((rs) =>
                      rs.map((x, j) => (j === i ? { ...x, percent: e.target.value } : x)),
                    )
                  }
                />
              </Field>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('common.delete')}
                disabled={rows.length === 1}
                onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!unused.length || rows.length >= 20}
              onClick={() => setRows((rs) => [...rs, { ...unused[0], percent: '0' }])}
            >
              <Plus /> {t('releaseDetail.addHolder')}
            </Button>
            <span
              className={`tabular text-sm ${Math.abs(total - 100) < 0.005 ? 'text-emerald-400' : 'text-red-400'}`}
              role="status"
            >
              {t('releaseDetail.splitsTotal', {
                total: formatNumber(Math.round(total * 100) / 100, locale),
              })}
            </span>
          </div>
          {dup && (
            <p role="alert" className="text-xs text-red-400">
              {t('releaseDetail.splitsDuplicate')}
            </p>
          )}
          <p className="text-xs text-fg-subtle">{t('releaseDetail.splitsAppendOnly')}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Hududlar ----------------

const TERRITORY_RE = /^[A-Z]{2}$/;
/** ISO 3166-1 alpha-2 namunasi (tarjima qilinmaydi). */
const TERRITORY_EXAMPLE = ['UZ', 'KZ', 'TJ'].join(', ');

export function parseTerritories(raw: string): { codes: string[]; invalid: string[] } {
  const parts = raw
    .split(/[\s,;]+/)
    .map((p) => p.trim().toUpperCase())
    .filter(Boolean);
  const codes = [...new Set(parts.filter((p) => TERRITORY_RE.test(p)))];
  return { codes, invalid: parts.filter((p) => !TERRITORY_RE.test(p)) };
}

export function AvailabilityCard({
  release,
  canEdit,
}: {
  release: ReleaseDetail;
  canEdit: boolean;
}) {
  const { t } = useT();
  const api = getApi();
  const cache = useReleaseCache(release.id);
  const av = release.availability;
  const [mode, setMode] = useState<'world' | (typeof AVAILABILITY_MODES)[number]>(
    av ? av.mode : 'world',
  );
  const [raw, setRaw] = useState(av?.territories.join(', ') ?? '');
  useEffect(() => {
    setMode(av ? av.mode : 'world');
    setRaw(av?.territories.join(', ') ?? '');
  }, [av]);
  const parsed = parseTerritories(raw);
  const valid = mode === 'world' || (parsed.codes.length > 0 && parsed.invalid.length === 0);
  const save = useMutation({
    mutationFn: () =>
      api.setAvailability(
        release.id,
        mode === 'world' ? null : { mode, territories: parsed.codes },
      ),
    onSuccess: (r) => {
      cache(r);
      toast.success(t('releaseDetail.availabilitySaved'));
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Globe2 className="size-4 text-fg-subtle" /> {t('releaseDetail.availabilityTitle')}
          </span>
        }
        description={t('releaseDetail.availabilityHint')}
      />
      <CardBody className="flex flex-col gap-4">
        <Field label={t('releaseDetail.availabilityMode')}>
          <Select
            disabled={!canEdit}
            value={mode}
            onValueChange={(v) => setMode(v as typeof mode)}
            options={[
              { value: 'world', label: t('releaseDetail.worldwide') },
              { value: 'include', label: t('releaseDetail.onlyIn') },
              { value: 'exclude', label: t('releaseDetail.exceptIn') },
            ]}
          />
        </Field>
        {mode !== 'world' && (
          <Field
            label={t('releaseDetail.territories')}
            hint={t('releaseDetail.territoriesHint')}
            error={
              parsed.invalid.length
                ? t('releaseDetail.territoriesInvalid', { codes: parsed.invalid.join(', ') })
                : undefined
            }
          >
            <Input
              disabled={!canEdit}
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              placeholder={TERRITORY_EXAMPLE}
            />
          </Field>
        )}
        {canEdit ? (
          <Button
            className="self-start"
            onClick={() => save.mutate()}
            disabled={!valid}
            loading={save.isPending}
          >
            <Save /> {t('common.save')}
          </Button>
        ) : (
          <p className="text-xs text-fg-subtle">{t('releaseDetail.readOnly')}</p>
        )}
      </CardBody>
    </Card>
  );
}

// ---------------- Statistika ----------------

export function ReleaseStatsCard({ release }: { release: ReleaseDetail }) {
  const { t, locale } = useT();
  const api = getApi();
  const [range, setRange] = useState<StatsRange>('28d');
  const q = useQuery({
    queryKey: ['release-stats', release.id, range],
    queryFn: () => api.releaseStats(release.id, range),
    enabled: release.status === 'published' || !!release.publishedAt,
  });
  const sourceLabel = (k: string) =>
    (SOURCE_KEYS as readonly string[]).includes(k)
      ? t(`sources.${k as (typeof SOURCE_KEYS)[number]}`)
      : k;
  const rangeLabel = {
    '7d': t('common.last7'),
    '28d': t('common.last28'),
    '90d': t('common.last90'),
    '365d': t('common.last365'),
  };
  if (!(release.status === 'published' || release.publishedAt)) {
    return (
      <Card>
        <EmptyState
          icon={<BarChart3 />}
          title={t('dashboard.emptyTitle')}
          description={t('releaseDetail.statsAfterPublish')}
        />
      </Card>
    );
  }
  const d = q.data;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Segmented
          size="sm"
          label={t('dashboard.range')}
          value={range}
          onChange={setRange}
          options={STATS_RANGES.map((r) => ({ value: r, label: rangeLabel[r] }))}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label={t('dashboard.streams')}
          value={d?.totals.streams ?? 0}
          loading={q.isLoading}
        />
        <KpiCard
          label={t('dashboard.listeners')}
          value={d?.totals.listeners ?? 0}
          loading={q.isLoading}
        />
        <KpiCard label={t('dashboard.likes')} value={d?.totals.likes ?? 0} loading={q.isLoading} />
        <KpiCard
          label={t('releaseDetail.playlistAdds')}
          value={d?.totals.playlistAdds ?? 0}
          loading={q.isLoading}
        />
      </div>
      <Card>
        <CardHeader title={t('dashboard.chartTitle')} />
        <CardBody>
          {d ? (
            <TimeSeriesChart
              title={t('dashboard.streams')}
              data={d.series}
              xKey="date"
              series={[{ key: 'streams', label: t('dashboard.streams') }]}
            />
          ) : (
            <ChartSkeleton />
          )}
        </CardBody>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('dashboard.sources')} />
          <CardBody>
            {d?.sources.length ? (
              <BarList
                items={d.sources.map((s) => ({ label: sourceLabel(s.source), value: s.streams }))}
                valueFormat={(v) => formatNumber(v, locale)}
              />
            ) : (
              <p className="text-sm text-fg-muted">{t('releaseDetail.noData')}</p>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t('dashboard.geography')} />
          <CardBody>
            {d?.cities.length ? (
              <BarList
                items={d.cities.slice(0, 8).map((c) => ({ label: c.city, value: c.streams }))}
                valueFormat={(v) => formatNumber(v, locale)}
              />
            ) : (
              <p className="text-sm text-fg-muted">{t('releaseDetail.noData')}</p>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

// ---------------- Revision (e'lon qilingan reliz) ----------------

export function RevisionsCard({
  release,
  canRevise,
}: {
  release: ReleaseDetail;
  canRevise: boolean;
}) {
  const { t, locale } = useT();
  const api = getApi();
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ['revisions', release.id],
    queryFn: () => api.revisions(release.id),
    enabled: release.status !== 'draft',
  });
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <FileClock className="size-4 text-fg-subtle" /> {t('releaseDetail.revisionsTitle')}
          </span>
        }
        description={t('releaseDetail.revisionsHint')}
        action={
          canRevise && (
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              <Plus /> {t('releaseDetail.requestChange')}
            </Button>
          )
        }
      />
      <CardBody className="pt-2">
        {q.data?.length ? (
          <ul className="divide-y divide-line">
            {q.data.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="text-fg">
                  {r.entityType === 'album'
                    ? t('releaseDetail.revisionAlbum', { n: r.revision })
                    : t('releaseDetail.revisionTrack', {
                        title: release.tracks.find((x) => x.id === r.entityId)?.title ?? '—',
                        n: r.revision,
                      })}
                  <span className="block text-xs text-fg-subtle">
                    {formatDateTime(r.createdAt, locale)}
                  </span>
                </span>
                <StatusBadge
                  status={r.status}
                  label={t(`releaseDetail.revisionStatus.${r.status}`)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-4 text-sm text-fg-muted">{t('releaseDetail.noRevisions')}</p>
        )}
      </CardBody>
      {open && <AlbumRevisionDialog release={release} onClose={() => setOpen(false)} />}
    </Card>
  );
}

function AlbumRevisionDialog({
  release,
  onClose,
}: {
  release: ReleaseDetail;
  onClose: () => void;
}) {
  const { t } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const cache = useReleaseCache(release.id);
  const [title, setTitle] = useState(release.title);
  const [copyright, setCopyright] = useState(release.copyrightLine ?? '');
  const [description, setDescription] = useState(release.description ?? '');
  const body = {
    ...(title.trim() && title.trim() !== release.title ? { title: title.trim() } : {}),
    ...(copyright !== (release.copyrightLine ?? '') ? { copyrightLine: copyright || null } : {}),
    ...(description !== (release.description ?? '') ? { description: description || null } : {}),
  };
  const m = useMutation({
    mutationFn: () => api.createAlbumRevision(release.id, body),
    onSuccess: () => {
      toast.success(t('releaseDetail.revisionSent'));
      void qc.invalidateQueries({ queryKey: ['revisions', release.id] });
      cache();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={t('releaseDetail.albumRevisionTitle')}
        description={t('releaseDetail.revisionModeration')}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              onClick={() => m.mutate()}
              disabled={!Object.keys(body).length}
              loading={m.isPending}
            >
              {t('releaseDetail.sendForReview')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label={t('wizard.releaseTitle')}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          </Field>
          <Field label={t('wizard.copyright')} hint={t('wizard.copyrightHint')}>
            <Input
              value={copyright}
              onChange={(e) => setCopyright(e.target.value)}
              maxLength={200}
            />
          </Field>
          <Field label={t('releaseDetail.description')}>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={5000}
              className="min-h-28"
            />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TrackRevisionDialog({
  release,
  track,
  onClose,
}: {
  release: ReleaseDetail;
  track: StudioTrack;
  onClose: () => void;
}) {
  const { t } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const cache = useReleaseCache(release.id);
  const [title, setTitle] = useState(track.title);
  const [version, setVersion] = useState(track.version ?? '');
  const [explicit, setExplicit] = useState(track.explicit);
  const current = track.featuredArtists ?? [];
  const [featured, setFeatured] = useState(current);
  const body = {
    ...(title.trim() && title.trim() !== track.title ? { title: title.trim() } : {}),
    ...(version !== (track.version ?? '') ? { version: version.trim() || null } : {}),
    ...(explicit !== track.explicit ? { explicit } : {}),
    ...(sameArtists(featured, current) ? {} : { featuredArtistIds: featured.map((a) => a.id) }),
  };
  const m = useMutation({
    mutationFn: () => api.createTrackRevision(track.id, body),
    onSuccess: () => {
      toast.success(t('releaseDetail.revisionSent'));
      void qc.invalidateQueries({ queryKey: ['revisions', release.id] });
      cache();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={t('releaseDetail.trackRevisionTitle', { track: track.title })}
        description={t('releaseDetail.revisionModeration')}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              onClick={() => m.mutate()}
              disabled={!Object.keys(body).length}
              loading={m.isPending}
            >
              {t('releaseDetail.sendForReview')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label={t('wizard.trackTitle')}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          </Field>
          <Field label={t('wizard.version')} hint={t('wizard.versionHint')}>
            <Input value={version} onChange={(e) => setVersion(e.target.value)} maxLength={80} />
          </Field>
          <label className="flex items-start gap-3 text-sm text-fg">
            <Checkbox checked={explicit} onCheckedChange={(v) => setExplicit(v === true)} />
            <span>
              {t('wizard.explicit')}
              <span className="block text-xs text-fg-subtle">{t('wizard.explicitHint')}</span>
            </span>
          </label>
          <FeaturedArtistsField
            value={featured}
            primaryArtistId={release.primaryArtist.id}
            onChange={setFeatured}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Takedown ----------------

export function TakedownDialog({
  release,
  onClose,
}: {
  release: ReleaseDetail;
  onClose: () => void;
}) {
  const { t } = useT();
  const api = getApi();
  const cache = useReleaseCache(release.id);
  const [reason, setReason] = useState<TakedownInput['reason']>('rights_holder_request');
  const [note, setNote] = useState('');
  const m = useMutation({
    mutationFn: () => api.requestTakedown(release.id, { reason, note: note.trim() }),
    onSuccess: () => {
      toast.success(t('releaseDetail.takedownSent'));
      cache();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={t('releaseDetail.takedownTitle', { title: release.title })}
        description={t('releaseDetail.takedownBody')}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              onClick={() => m.mutate()}
              disabled={note.trim().length < 3}
              loading={m.isPending}
            >
              <Flag /> {t('releaseDetail.takedownSubmit')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label={t('releaseDetail.takedownReason')}>
            <Select
              value={reason}
              onValueChange={(v) => setReason(v as TakedownInput['reason'])}
              options={TAKEDOWN_REASONS.map((r) => ({
                value: r,
                label: t(`releaseDetail.takedownReasons.${r}`),
              }))}
            />
          </Field>
          <Field label={t('releaseDetail.takedownNote')} hint={t('releaseDetail.takedownNoteHint')}>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={2000}
              className="min-h-28"
            />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function releaseFacts(
  release: ReleaseDetail,
  t: ReturnType<typeof useT>['t'],
  locale: ReturnType<typeof useT>['locale'],
) {
  return [
    { label: t('releases.colType'), value: t(`releaseTypes.${release.type}`) },
    { label: t('releases.colArtist'), value: release.primaryArtist.name },
    {
      label: t('releases.colDate'),
      value: release.releaseDate ? formatDate(release.releaseDate, locale) : '—',
    },
    { label: t('releases.colTracks'), value: release.tracks.length },
    {
      label: t('releaseDetail.submittedAt'),
      value: release.submittedAt ? formatDateTime(release.submittedAt, locale) : '—',
    },
    {
      label: t('releaseDetail.publishedAt'),
      value: release.publishedAt ? formatDateTime(release.publishedAt, locale) : '—',
    },
    { label: t('wizard.upc'), value: release.upc ?? '—' },
    { label: t('releases.colUpdated'), value: formatDateTime(release.updatedAt, locale) },
  ];
}
