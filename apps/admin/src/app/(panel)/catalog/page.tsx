'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Disc3, EyeOff, Pencil, Plus, RotateCcw, Tags, Zap } from 'lucide-react';
import { LOCALES, type Genre } from '@zornavo/shared';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  LOCALE_LABELS,
  PageHeader,
  StatusBadge,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  cn,
  formatCompact,
  formatDate,
  formatDuration,
  toast,
  type FilterDef,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useUpdateRow } from '@/lib/hooks';
import { useSession } from '@/components/session';
import { ResourceTable } from '@/components/resource-table';
import { TrackTagsDialog } from '@/components/oqim/track-tags-dialog';
import type { CatalogAlbum, CatalogArtist, CatalogTrack } from '@/lib/mock-data';

function GenreDialog({ genre, onClose }: { genre: Genre | 'new' | null; onClose: () => void }) {
  const { t } = useT();
  const qc = useQueryClient();
  const api = getApi();
  const initial =
    genre && genre !== 'new' ? genre.names : { 'uz-Latn': '', 'uz-Cyrl': '', ru: '', en: '' };
  const [names, setNames] = useState<Record<string, string>>(initial);
  const [touched, setTouched] = useState(false);
  const valid = LOCALES.every((l) => names[l]?.trim());
  const save = async () => {
    setTouched(true);
    if (!valid) return;
    if (genre === 'new')
      await api.create('genres', {
        id: `gen_${Date.now()}`,
        slug: names.en!.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        names: names as Genre['names'],
        trackCount: 0,
        active: true,
      });
    else if (genre) await api.update('genres', genre.id, { names: names as Genre['names'] });
    await qc.invalidateQueries({ queryKey: ['res', 'genres'] });
    toast.success(t('catalog.genreSaved'));
    onClose();
  };
  return (
    <Dialog open={!!genre} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        key={genre === 'new' ? 'new' : genre?.id}
        title={genre === 'new' ? t('catalog.addGenre') : t('common.edit')}
        description={t('catalog.genreNames')}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void save()}>{t('common.save')}</Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {LOCALES.map((l) => (
            <Field
              key={l}
              label={LOCALE_LABELS[l].name}
              error={touched && !names[l]?.trim() ? t('validation.required') : undefined}
            >
              <Input
                value={names[l] ?? ''}
                maxLength={80}
                onChange={(e) => setNames((n) => ({ ...n, [l]: e.target.value }))}
                lang={l}
              />
            </Field>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const TABS = ['artists', 'albums', 'tracks', 'genres'];

export default function CatalogPage() {
  const { t, locale } = useT();
  const { can } = useSession();
  const edit = can('catalog.write');
  const updArtist = useUpdateRow('catalogArtists');
  const updTrack = useUpdateRow('tracks');
  const updGenre = useUpdateRow('genres');
  const [genre, setGenre] = useState<Genre | 'new' | null>(null);
  const [tagsFor, setTagsFor] = useState<{ id: string; title: string } | null>(null);
  // Bo'lim manzilda turadi: tahrirlashdan qaytganda va sahifa yangilanganda o'sha bo'lim ochiladi.
  const [tab, setTab] = useState('artists');
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get('tab');
    if (v && TABS.includes(v)) setTab(v);
  }, []);
  const changeTab = (v: string) => {
    setTab(v);
    window.history.replaceState(null, '', `?tab=${v}`);
  };
  const undo = t('common.undo');
  const statusFilter = <T extends { status: string }>(): FilterDef<T>[] => [
    {
      id: 'status',
      label: t('cols.status'),
      options: ['published', 'taken_down', 'scheduled'].map((s) => ({
        value: s,
        label: t(`status.${s as 'published'}`),
      })),
      predicate: (r: T, v: string) => r.status === v,
    },
  ];
  return (
    <>
      <PageHeader
        title={t('catalog.title')}
        description={t('catalog.subtitle')}
        actions={
          edit && (
            <Button asChild>
              <Link href="/catalog/new">
                <Plus /> {t('xUpload.nav')}
              </Link>
            </Button>
          )
        }
      />
      <Tabs value={tab} onValueChange={changeTab}>
        <TabsList>
          <TabsTrigger value="artists">{t('catalog.tabArtists')}</TabsTrigger>
          <TabsTrigger value="albums">{t('catalog.tabAlbums')}</TabsTrigger>
          <TabsTrigger value="tracks">{t('catalog.tabTracks')}</TabsTrigger>
          <TabsTrigger value="genres">{t('catalog.tabGenres')}</TabsTrigger>
        </TabsList>
        <TabsContent value="artists">
          <ResourceTable
            resource="catalogArtists"
            label={t('catalog.tabArtists')}
            searchText={(a) => `${a.name} ${a.labels.join(' ')}`}
            filters={statusFilter<CatalogArtist>()}
            initialSort={{ id: 'listeners', dir: 'desc' }}
            columns={[
              {
                id: 'name',
                header: t('cols.name'),
                primary: true,
                sortValue: (a) => a.name,
                cell: (a) => (
                  <span className="flex items-center gap-1.5 font-medium text-fg">
                    {a.name}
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
              {
                id: 'tracks',
                header: t('cols.tracks'),
                align: 'right',
                sortValue: (a) => a.tracks,
                cell: (a) => a.tracks,
                hideOnMobile: true,
              },
              {
                id: 'verified',
                header: t('catalog.verified'),
                cell: (a) => (
                  <Switch
                    checked={a.verified}
                    disabled={!edit}
                    aria-label={`${a.name}: ${t('catalog.verified')}`}
                    onCheckedChange={(v) =>
                      updArtist(
                        a.id,
                        { verified: v },
                        {
                          message: t('common.updated'),
                          undoLabel: undo,
                          before: { verified: a.verified },
                        },
                      )
                    }
                  />
                ),
              },
              {
                id: 'ai',
                header: 'AI',
                cell: (a) => (
                  <Switch
                    checked={a.ai}
                    disabled={!edit}
                    aria-label={`${a.name}: ${t('xAi.label')}`}
                    onCheckedChange={(v) =>
                      updArtist(
                        a.id,
                        { ai: v },
                        { message: t('common.updated'), undoLabel: undo, before: { ai: a.ai } },
                      )
                    }
                  />
                ),
              },
              {
                id: 'auto',
                header: (
                  <Tooltip content={t('artists.autoApproveHint')}>
                    <span className="inline-flex items-center gap-1">
                      <Zap className="size-3.5" /> {t('artists.autoApprove')}
                    </span>
                  </Tooltip>
                ),
                mobileLabel: t('artists.autoApprove'),
                cell: (a) => (
                  <Switch
                    checked={a.autoApprove}
                    disabled={!can('partners.manage')}
                    aria-label={`${a.name}: ${t('artists.autoApprove')}`}
                    onCheckedChange={(v) =>
                      updArtist(
                        a.id,
                        { autoApprove: v },
                        {
                          message: t('common.updated'),
                          undoLabel: undo,
                          before: { autoApprove: a.autoApprove },
                        },
                      )
                    }
                  />
                ),
              },
              {
                id: 'status',
                header: t('cols.status'),
                cell: (a) => <StatusBadge status={a.status} />,
              },
            ]}
          />
        </TabsContent>
        <TabsContent value="albums">
          <ResourceTable
            resource="albums"
            label={t('catalog.tabAlbums')}
            searchText={(a) => `${a.title} ${a.artist}`}
            filters={statusFilter<CatalogAlbum>()}
            initialSort={{ id: 'streams', dir: 'desc' }}
            columns={[
              {
                id: 'title',
                header: t('cols.title'),
                primary: true,
                sortValue: (a) => a.title,
                cell: (a) => (
                  <span className="flex items-center gap-3 font-medium text-fg">
                    {a.coverUrl ? (
                      <img
                        src={a.coverUrl}
                        alt=""
                        loading="lazy"
                        className="size-10 shrink-0 rounded-md border border-line object-cover"
                      />
                    ) : (
                      <span className="grid size-10 shrink-0 place-items-center rounded-md border border-line text-fg-subtle">
                        <Disc3 className="size-4" />
                      </span>
                    )}
                    {a.title}
                  </span>
                ),
              },
              {
                id: 'artist',
                header: t('cols.artist'),
                sortValue: (a) => a.artist,
                cell: (a) => a.artist,
              },
              {
                id: 'type',
                header: t('cols.type'),
                cell: (a) => <Badge>{t(`xUpload.types.${a.type}`)}</Badge>,
                hideOnMobile: true,
              },
              {
                id: 'tracks',
                header: t('cols.tracks'),
                align: 'right',
                cell: (a) => a.tracks,
                hideOnMobile: true,
              },
              {
                id: 'streams',
                header: t('cols.streams'),
                align: 'right',
                sortValue: (a) => a.streams,
                cell: (a) => formatCompact(a.streams, locale),
              },
              {
                id: 'date',
                header: t('cols.date'),
                sortValue: (a) => a.releasedAt,
                cell: (a) => formatDate(a.releasedAt, locale),
                hideOnMobile: true,
              },
              {
                id: 'status',
                header: t('cols.status'),
                cell: (a) => <StatusBadge status={a.status} />,
              },
            ]}
            rowActions={(a) =>
              edit && (
                <Button size="sm" variant="ghost" asChild>
                  <Link
                    href={`/catalog/${a.id}/edit`}
                    aria-label={`${t('common.edit')}: ${a.title}`}
                  >
                    <Pencil /> {t('common.edit')}
                  </Link>
                </Button>
              )
            }
          />
        </TabsContent>
        <TabsContent value="tracks">
          <ResourceTable
            resource="tracks"
            label={t('catalog.tabTracks')}
            searchText={(a) => `${a.title} ${a.artist} ${a.isrc}`}
            filters={[
              ...statusFilter<CatalogTrack>(),
              {
                id: 'genre',
                label: t('cols.genre'),
                options: ['Pop', 'Estrada', 'Hip-hop', 'Maqom', 'Rok', 'Elektron'].map((g) => ({
                  value: g,
                  label: g,
                })),
                predicate: (r, v) => r.genre === v,
              },
            ]}
            initialSort={{ id: 'streams', dir: 'desc' }}
            columns={[
              {
                id: 'title',
                header: t('cols.title'),
                primary: true,
                sortValue: (a) => a.title,
                cell: (a) => (
                  <span className="flex items-center gap-1.5 font-medium text-fg">
                    {a.title}
                    {a.explicit && <Badge className="px-1 py-0 text-[10px]">E</Badge>}
                    {(a.ai || a.artistAi) && <Badge className="px-1 py-0 text-[10px]">AI</Badge>}
                  </span>
                ),
              },
              {
                id: 'artist',
                header: t('cols.artist'),
                sortValue: (a) => a.artist,
                cell: (a) => a.artist,
              },
              { id: 'genre', header: t('cols.genre'), cell: (a) => a.genre, hideOnMobile: true },
              {
                id: 'dur',
                header: t('cols.duration'),
                align: 'right',
                cell: (a) => formatDuration(a.durationSec),
                hideOnMobile: true,
              },
              {
                id: 'isrc',
                header: 'ISRC',
                cell: (a) => <span className="font-mono text-xs">{a.isrc || '—'}</span>,
                hideOnMobile: true,
              },
              {
                id: 'streams',
                header: t('cols.streams'),
                align: 'right',
                sortValue: (a) => a.streams,
                cell: (a) => formatCompact(a.streams, locale),
              },
              {
                id: 'status',
                header: t('cols.status'),
                cell: (a) => <StatusBadge status={a.status} />,
              },
            ]}
            rowActions={(a) =>
              edit && (
                <>
                  {a.albumId && (
                    <Button size="icon-sm" variant="ghost" asChild>
                      <Link
                        href={`/catalog/${a.albumId}/edit?track=${a.id}`}
                        aria-label={`${t('common.edit')}: ${a.title}`}
                        title={t('common.edit')}
                      >
                        <Pencil />
                      </Link>
                    </Button>
                  )}
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`${t('xOqim.tags')}: ${a.title}`}
                    title={t('xOqim.tags')}
                    onClick={() => setTagsFor({ id: a.id, title: a.title })}
                  >
                    <Tags />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    disabled={a.artistAi}
                    aria-pressed={a.ai || a.artistAi}
                    aria-label={`${a.title}: ${t('xAi.label')}`}
                    title={t(a.artistAi ? 'xAi.byArtist' : 'xAi.label')}
                    className={cn('text-xs font-bold', (a.ai || a.artistAi) && 'text-accent')}
                    onClick={() =>
                      updTrack(
                        a.id,
                        { ai: !a.ai },
                        { message: t('common.updated'), undoLabel: undo, before: { ai: a.ai } },
                      )
                    }
                  >
                    AI
                  </Button>
                  {a.status === 'published' ? (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`${t('catalog.takeDown')}: ${a.title}`}
                      title={t('catalog.takeDown')}
                      onClick={() =>
                        updTrack(
                          a.id,
                          { status: 'taken_down' },
                          {
                            message: t('catalog.takenDown'),
                            undoLabel: undo,
                            before: { status: 'published' },
                          },
                        )
                      }
                    >
                      <EyeOff />
                    </Button>
                  ) : (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`${t('catalog.restore')}: ${a.title}`}
                      title={t('catalog.restore')}
                      onClick={() =>
                        updTrack(a.id, { status: 'published' }, { message: t('common.updated') })
                      }
                    >
                      <RotateCcw />
                    </Button>
                  )}
                </>
              )
            }
          />
        </TabsContent>
        <TabsContent value="genres">
          <ResourceTable
            resource="genres"
            label={t('catalog.tabGenres')}
            searchText={(g) => Object.values(g.names).join(' ')}
            toolbar={
              edit && (
                <Button size="sm" onClick={() => setGenre('new')}>
                  <Plus /> {t('catalog.addGenre')}
                </Button>
              )
            }
            columns={[
              {
                id: 'name',
                header: t('cols.name'),
                primary: true,
                sortValue: (g) => g.names[locale],
                cell: (g) => <span className="font-medium text-fg">{g.names[locale]}</span>,
              },
              ...LOCALES.filter((l) => l !== locale).map((l) => ({
                id: l,
                header: LOCALE_LABELS[l].short,
                cell: (g: Genre) => g.names[l],
                hideOnMobile: true,
              })),
              {
                id: 'tracks',
                header: t('cols.tracks'),
                align: 'right',
                sortValue: (g) => g.trackCount,
                cell: (g) => formatCompact(g.trackCount, locale),
              },
              {
                id: 'active',
                header: t('catalog.active'),
                cell: (g) => (
                  <Switch
                    checked={g.active}
                    disabled={!edit}
                    aria-label={`${g.names[locale]}: ${t('catalog.active')}`}
                    onCheckedChange={(v) =>
                      updGenre(
                        g.id,
                        { active: v },
                        {
                          message: t('common.updated'),
                          undoLabel: undo,
                          before: { active: g.active },
                        },
                      )
                    }
                  />
                ),
              },
            ]}
            rowActions={(g) =>
              edit && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`${t('common.edit')}: ${g.names[locale]}`}
                  onClick={() => setGenre(g)}
                >
                  <Pencil />
                </Button>
              )
            }
          />
        </TabsContent>
      </Tabs>
      <GenreDialog genre={genre} onClose={() => setGenre(null)} />
      <TrackTagsDialog track={tagsFor} onClose={() => setTagsFor(null)} />
    </>
  );
}
