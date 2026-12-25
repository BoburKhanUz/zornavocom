'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Clock, Disc3, Flag, Pencil, Send } from 'lucide-react';
import {
  Avatar,
  Button,
  Callout,
  Card,
  CardBody,
  DefinitionList,
  EmptyState,
  PageHeader,
  Skeleton,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  formatDateTime,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorCode, errorMessage, getApi } from '@/lib/api';
import { releaseActions } from '@/lib/api-gaps';
import { canEditSplits } from '@/lib/permissions';
import { useSession } from '@/components/session';
import { PublisherBadge } from '@/components/publisher';
import { PresalePanel } from '@/components/presale-panel';
import {
  AvailabilityCard,
  ReleaseStatsCard,
  RevisionsCard,
  TakedownDialog,
  TracksCard,
  releaseFacts,
} from '@/components/release-detail';

export default function ReleaseDetailPage() {
  const { t, locale } = useT();
  const { id } = useParams<{ id: string }>();
  const { mode, can, ctx } = useSession();
  const api = getApi();
  const q = useQuery({
    queryKey: ['release', id],
    queryFn: () => api.getRelease(id),
    retry: (n, e) => errorCode(e) !== 'NOT_FOUND' && n < 2,
  });
  const [takedown, setTakedown] = useState(false);
  const initialTab = useSearchParams().get('tab') === 'presale' ? 'presale' : 'overview';
  const r = q.data;

  if (q.isLoading) return <Skeleton className="h-96 rounded-xl" />;
  if (!r) {
    return (
      <Card>
        <EmptyState
          icon={<Disc3 />}
          title={t('releaseDetail.notFound')}
          description={q.error ? errorMessage(t, q.error) : undefined}
          action={
            <Button variant="secondary" asChild>
              <Link href="/releases">{t('nav.releases')}</Link>
            </Button>
          }
        />
      </Card>
    );
  }

  const canEdit =
    mode === 'artist'
      ? can('release.upload', r.publisherLabel?.id ?? undefined)
      : can('release.uploadOnBehalf');
  const a = releaseActions(r, canEdit);

  return (
    <>
      <PageHeader
        breadcrumb={
          <Link href="/releases" className="hover:text-fg">
            {t('nav.releases')}
          </Link>
        }
        title={r.title}
        description={`${r.primaryArtist.name} · ${t(`releaseTypes.${r.type}`)}`}
        actions={
          <>
            {a.edit && (
              <Button asChild>
                <Link href={`/releases/new?from=${r.id}`}>
                  {r.status === 'rejected' ? <Send /> : <Pencil />}{' '}
                  {r.status === 'rejected'
                    ? t('releases.fixAndResubmit')
                    : t('releases.continueDraft')}
                </Link>
              </Button>
            )}
            {a.takedown && (
              <Button variant="secondary" onClick={() => setTakedown(true)}>
                <Flag /> {t('releaseDetail.takedown')}
              </Button>
            )}
          </>
        }
      />

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        {r.cover?.url ? (
          <img
            src={r.cover.url}
            alt={t('wizard.coverTitle')}
            width={112}
            height={112}
            className="size-28 rounded-xl object-cover ring-1 ring-line"
          />
        ) : (
          <Avatar name={r.title} square size={112} />
        )}
        <div className="flex flex-col items-start gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={r.status} />
            <PublisherBadge labelName={r.publisherLabel?.name ?? null} />
          </div>
          <p className="max-w-xl text-sm text-fg-muted">{t(`releases.statusHelp.${r.status}`)}</p>
        </div>
      </div>

      <div className="mb-6 flex flex-col gap-3">
        {r.status === 'rejected' && (
          <Callout tone="danger" icon={<AlertTriangle />} title={t('releases.rejectedReason')}>
            <p className="whitespace-pre-line">
              {r.rejectionReason ?? t('releaseDetail.noReason')}
            </p>
            {a.resubmit && (
              <p className="mt-2 text-sm opacity-90">{t('releaseDetail.resubmitHint')}</p>
            )}
          </Callout>
        )}
        {r.pendingRevision && (
          <Callout tone="info" icon={<Clock />}>
            {t('releaseDetail.pendingRevision', {
              date: formatDateTime(r.pendingRevision.createdAt, locale),
            })}
          </Callout>
        )}
        {r.takedownRequested && (
          <Callout tone="warning" icon={<Flag />}>
            {t('releaseDetail.takedownPending')}
          </Callout>
        )}
      </div>

      <Tabs defaultValue={initialTab}>
        <TabsList aria-label={r.title}>
          <TabsTrigger value="overview">{t('releaseDetail.tabOverview')}</TabsTrigger>
          <TabsTrigger value="stats">{t('releaseDetail.tabStats')}</TabsTrigger>
          <TabsTrigger value="availability">{t('releaseDetail.tabAvailability')}</TabsTrigger>
          {r.status !== 'draft' && (
            <TabsTrigger value="revisions">{t('releaseDetail.tabRevisions')}</TabsTrigger>
          )}
          <TabsTrigger value="presale">{t('presale.tab')}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
            <TracksCard
              release={r}
              canSplits={a.splits && canEditSplits(ctx, r)}
              splitsOwnerOnly={a.splits && !canEditSplits(ctx, r)}
              canLyrics={a.lyrics}
              canRevise={a.revise}
            />
            <Card>
              <CardBody>
                <DefinitionList items={releaseFacts(r, t, locale)} />
              </CardBody>
            </Card>
          </div>
        </TabsContent>
        <TabsContent value="stats">
          <ReleaseStatsCard release={r} />
        </TabsContent>
        <TabsContent value="availability">
          <div className="max-w-2xl">
            <AvailabilityCard release={r} canEdit={a.territories} />
          </div>
        </TabsContent>
        {r.status !== 'draft' && (
          <TabsContent value="revisions">
            <div className="max-w-2xl">
              <RevisionsCard release={r} canRevise={a.revise} />
            </div>
          </TabsContent>
        )}
        <TabsContent value="presale">
          <div className="max-w-5xl">
            <PresalePanel release={r} canEdit={canEdit} />
          </div>
        </TabsContent>
      </Tabs>
      {takedown && <TakedownDialog release={r} onClose={() => setTakedown(false)} />}
    </>
  );
}
