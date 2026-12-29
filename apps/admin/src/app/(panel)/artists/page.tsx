'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  Building2,
  Check,
  FileSearch,
  FileText,
  Link2,
  Mic2,
  Pencil,
  X,
  Zap,
} from 'lucide-react';
import {
  Badge,
  Button,
  PageHeader,
  StatusBadge,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  formatCompact,
  formatDate,
  formatRelative,
  type FilterDef,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useUpdateRow } from '@/lib/hooks';
import { ResourceTable } from '@/components/resource-table';
import type { ApplicationRow, LabelRow } from '@/lib/mock-data';
import { ApplicationReviewSheet, type ReviewApplication } from './application-review';
import { EditButton } from '@/components/edit-form';
import { LabelDialog } from './label-dialog';
import { LabelArtistsCard } from './label-artists';
import { PlatformShareCell, PlatformShareDialog, type ShareHolder } from './platform-share';
import { useSession } from '@/components/session';
import { ArtistAccountDialog, type LinkTarget } from '@/components/artist-account';

export default function ArtistsPage() {
  const { t, locale } = useT();
  const [review, setReview] = useState<ReviewApplication | null>(null);
  const { can } = useSession();
  const [share, setShare] = useState<ShareHolder | null>(null);
  const [link, setLink] = useState<LinkTarget | null>(null);
  const [label, setLabel] = useState<LabelRow | null>(null);
  const [tab, setTab] = useState('applications');
  // Tahrirlash sahifasidan qaytganda o'sha bo'lim ochiladi
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get('tab');
    if (v && ['applications', 'artists', 'labels', 'claims'].includes(v)) setTab(v);
  }, []);
  const pickTab = (v: string) => {
    setTab(v);
    window.history.replaceState(null, '', `?tab=${v}`);
  };
  const updClaim = useUpdateRow('claims');
  const updArtist = useUpdateRow('catalogArtists');
  const undo = t('common.undo');
  const pendingFilter = <T extends { status: string }>(): FilterDef<T>[] => [
    {
      id: 'status',
      label: t('cols.status'),
      options: ['pending', 'approved', 'rejected'].map((s) => ({
        value: s,
        label: t(`status.${s as 'pending'}`),
      })),
      predicate: (r: T, v: string) => r.status === v,
    },
  ];
  return (
    <>
      <PageHeader title={t('artists.title')} description={t('artists.subtitle')} />
      <Tabs value={tab} onValueChange={pickTab}>
        <TabsList>
          <TabsTrigger value="applications">{t('artists.tabApplications')}</TabsTrigger>
          <TabsTrigger value="artists">{t('artists.tabArtists')}</TabsTrigger>
          <TabsTrigger value="labels">{t('artists.tabLabels')}</TabsTrigger>
          <TabsTrigger value="claims">{t('artists.tabClaims')}</TabsTrigger>
        </TabsList>
        <TabsContent value="applications">
          <ResourceTable
            resource="applications"
            label={t('artists.tabApplications')}
            searchText={(a) => `${a.name} ${a.applicant} ${a.phone}`}
            filters={pendingFilter<ApplicationRow>()}
            initialSort={{ id: 'date', dir: 'desc' }}
            columns={[
              {
                id: 'name',
                header: t('cols.name'),
                primary: true,
                sortValue: (a) => a.name,
                cell: (a) => (
                  <span className="flex items-center gap-2 font-medium text-fg">
                    {a.kind === 'label' ? (
                      <Building2 className="size-4 text-fg-subtle" />
                    ) : (
                      <Mic2 className="size-4 text-fg-subtle" />
                    )}
                    {a.name}
                  </span>
                ),
              },
              {
                id: 'kind',
                header: t('artists.kind'),
                cell: (a) => (
                  <Badge tone={a.kind === 'label' ? 'purple' : 'info'}>
                    {a.kind === 'label' ? t('artists.label') : t('artists.artist')}
                  </Badge>
                ),
              },
              {
                id: 'applicant',
                header: t('artists.applicant'),
                cell: (a) => (
                  <span className="flex flex-col">
                    <span>{a.applicant}</span>
                    <span className="text-xs text-fg-subtle">{a.phone}</span>
                  </span>
                ),
                hideOnMobile: true,
              },
              {
                id: 'docs',
                header: t('artists.documents'),
                cell: (a) => (
                  <span className="inline-flex items-center gap-1 text-fg-muted">
                    <FileText className="size-3.5" /> {a.documents}
                  </span>
                ),
                hideOnMobile: true,
              },
              {
                id: 'date',
                header: t('cols.created'),
                sortValue: (a) => a.submittedAt,
                cell: (a) => formatRelative(a.submittedAt, locale),
              },
              {
                id: 'status',
                header: t('cols.status'),
                cell: (a) => <StatusBadge status={a.status} />,
              },
            ]}
            onRowClick={(a) => setReview(a as ReviewApplication)}
            rowActions={(a) => (
              <Button
                size="sm"
                variant={a.status === 'pending' ? 'primary' : 'ghost'}
                onClick={() => setReview(a as ReviewApplication)}
              >
                <FileSearch />{' '}
                {a.status === 'pending' ? t('xGaps.review.open') : t('xGaps.review.view')}
              </Button>
            )}
          />
          <ApplicationReviewSheet app={review} onClose={() => setReview(null)} />
        </TabsContent>
        <TabsContent value="artists">
          <ResourceTable
            resource="catalogArtists"
            label={t('artists.tabArtists')}
            searchText={(a) => a.name}
            initialSort={{ id: 'listeners', dir: 'desc' }}
            columns={[
              {
                id: 'name',
                header: t('cols.artist'),
                primary: true,
                sortValue: (a) => a.name,
                cell: (a) => (
                  <span className="flex items-center gap-1.5 font-medium text-fg">
                    {can('catalog.write') ? (
                      <Link href={`/artists/${a.id}/edit`} className="hover:underline">
                        {a.name}
                      </Link>
                    ) : (
                      a.name
                    )}
                    {a.verified && (
                      <BadgeCheck
                        className="size-4 text-accent"
                        aria-label={t('catalog.verified')}
                      />
                    )}
                    {a.ai && <Badge className="px-1 py-0 text-[10px]">AI</Badge>}
                  </span>
                ),
              },
              {
                id: 'account',
                header: t('xArtist.account'),
                sortValue: (a) => a.account ?? '',
                cell: (a) =>
                  a.account ? (
                    <span className="text-fg">{a.account}</span>
                  ) : can('partners.manage') ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={t('xArtist.linkFor', { name: a.name })}
                      onClick={() => setLink({ id: a.id, name: a.name })}
                    >
                      <Link2 /> {t('xArtist.link')}
                    </Button>
                  ) : (
                    '—'
                  ),
              },
              {
                id: 'label',
                header: t('cols.label'),
                cell: (a) => (a.labels.length ? a.labels.join(', ') : '—'),
                hideOnMobile: true,
              },
              {
                id: 'listeners',
                header: t('cols.listeners'),
                align: 'right',
                sortValue: (a) => a.listeners,
                cell: (a) => formatCompact(a.listeners, locale),
              },
              ...(can('royalty.read')
                ? [
                    {
                      id: 'platformShare',
                      header: t('xShare.column'),
                      align: 'right' as const,
                      cell: (a: { id: string; name: string }) => (
                        <PlatformShareCell
                          holder={{ holderType: 'artist', id: a.id, name: a.name }}
                          onOpen={setShare}
                        />
                      ),
                    },
                  ]
                : []),
              {
                id: 'verified',
                header: t('catalog.verified'),
                cell: (a) => (
                  <Switch
                    checked={a.verified}
                    aria-label={`${a.name}: ${t('catalog.verified')}`}
                    onCheckedChange={(v) =>
                      updArtist(
                        a.id,
                        { verified: v },
                        {
                          message: t('artists.updated'),
                          undoLabel: undo,
                          before: { verified: a.verified },
                        },
                      )
                    }
                  />
                ),
              },
              {
                id: 'auto',
                header: (
                  <span className="inline-flex items-center gap-1">
                    <Zap className="size-3.5" /> {t('artists.autoApprove')}
                  </span>
                ),
                mobileLabel: t('artists.autoApprove'),
                cell: (a) => (
                  <Switch
                    checked={a.autoApprove}
                    aria-label={`${a.name}: ${t('artists.autoApprove')}`}
                    onCheckedChange={(v) =>
                      updArtist(
                        a.id,
                        { autoApprove: v },
                        {
                          message: t('artists.updated'),
                          undoLabel: undo,
                          before: { autoApprove: a.autoApprove },
                        },
                      )
                    }
                  />
                ),
              },
            ]}
            rowActions={(a) =>
              can('catalog.write') && (
                <Button size="icon-sm" variant="ghost" asChild>
                  <Link
                    href={`/artists/${a.id}/edit`}
                    aria-label={`${t('common.edit')}: ${a.name}`}
                    title={t('common.edit')}
                  >
                    <Pencil />
                  </Link>
                </Button>
              )
            }
          />
        </TabsContent>
        <TabsContent value="labels">
          <ResourceTable
            resource="labels"
            label={t('artists.tabLabels')}
            searchText={(l) => `${l.name} ${l.inn} ${l.owner}`}
            rowActions={
              can('partners.manage')
                ? (l) => <EditButton name={l.name} onClick={() => setLabel(l)} />
                : undefined
            }
            columns={[
              {
                id: 'name',
                header: t('cols.label'),
                primary: true,
                sortValue: (l) => l.name,
                cell: (l) => (
                  <span className="inline-flex items-center gap-1.5 font-medium text-fg">
                    {l.name}
                    {l.verified && (
                      <BadgeCheck
                        className="size-4 shrink-0 text-accent"
                        role="img"
                        aria-label={t('catalog.verified')}
                      />
                    )}
                  </span>
                ),
              },
              {
                id: 'inn',
                header: 'STIR',
                cell: (l) => <span className="font-mono text-xs">{l.inn}</span>,
              },
              { id: 'owner', header: t('cols.user'), cell: (l) => l.owner, hideOnMobile: true },
              {
                id: 'artists',
                header: t('artists.tabArtists'),
                align: 'right',
                sortValue: (l) => l.artists,
                cell: (l) => l.artists,
              },
              ...(can('royalty.read')
                ? [
                    {
                      id: 'platformShare',
                      header: t('xShare.column'),
                      align: 'right' as const,
                      cell: (l: { id: string; name: string }) => (
                        <PlatformShareCell
                          holder={{ holderType: 'label', id: l.id, name: l.name }}
                          onOpen={setShare}
                        />
                      ),
                    },
                  ]
                : []),
              {
                id: 'created',
                header: t('cols.created'),
                sortValue: (l) => l.createdAt,
                cell: (l) => formatDate(l.createdAt, locale),
                hideOnMobile: true,
              },
              {
                id: 'status',
                header: t('cols.status'),
                cell: (l) => (
                  <StatusBadge
                    status={l.status}
                    label={l.status === 'suspended' ? t('xEdit.label.suspended') : undefined}
                  />
                ),
              },
            ]}
          />
          <LabelArtistsCard />
        </TabsContent>
        <TabsContent value="claims">
          <ResourceTable
            resource="claims"
            label={t('artists.tabClaims')}
            searchText={(c) => `${c.artistPage} ${c.claimant}`}
            columns={[
              {
                id: 'page',
                header: t('artists.claimTarget'),
                primary: true,
                cell: (c) => <span className="font-medium text-fg">{c.artistPage}</span>,
              },
              { id: 'claimant', header: t('cols.claimant'), cell: (c) => c.claimant },
              {
                id: 'evidence',
                header: t('artists.evidence'),
                cell: (c) => <span className="text-fg-muted">{c.evidence}</span>,
                hideOnMobile: true,
              },
              {
                id: 'date',
                header: t('cols.created'),
                sortValue: (c) => c.submittedAt,
                cell: (c) => formatRelative(c.submittedAt, locale),
              },
              {
                id: 'status',
                header: t('cols.status'),
                cell: (c) => <StatusBadge status={c.status} />,
              },
            ]}
            rowActions={(c) =>
              c.status === 'pending' && (
                <span className="flex gap-1">
                  <Button
                    size="sm"
                    onClick={() =>
                      updClaim(
                        c.id,
                        { status: 'approved' },
                        {
                          message: t('artists.approved'),
                          undoLabel: undo,
                          before: { status: 'pending' },
                        },
                      )
                    }
                  >
                    <Check /> {t('artists.approve')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      updClaim(
                        c.id,
                        { status: 'rejected' },
                        {
                          message: t('artists.rejectedMsg'),
                          undoLabel: undo,
                          before: { status: 'pending' },
                        },
                      )
                    }
                  >
                    <X /> {t('artists.reject')}
                  </Button>
                </span>
              )
            }
          />
        </TabsContent>
      </Tabs>
      <ArtistAccountDialog artist={link} onClose={() => setLink(null)} />
      <PlatformShareDialog holder={share} onClose={() => setShare(null)} />
      {label && <LabelDialog key={label.id} row={label} onClose={() => setLabel(null)} />}
    </>
  );
}
