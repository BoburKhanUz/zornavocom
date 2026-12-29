'use client';
import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, ListMusic, Plus, Search, Send, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  DateTimeInput,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Skeleton,
  SortableList,
  StatusBadge,
  Textarea,
  cn,
  formatCompact,
  formatDateTime,
  formatDuration,
  toast,
  todayIn,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { errorText } from '@/lib/api-ext/error-text';
import { useResource } from '@/lib/hooks';
import type { EditorialPlaylist } from '@/lib/mock-data';

export default function PlaylistsPage() {
  const { t, locale } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const lists = useResource('playlists');
  const tracks = useResource('tracks');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EditorialPlaylist | null>(null);
  const [search, setSearch] = useState('');
  const [when, setWhen] = useState('');
  const active = lists.data?.find((p) => p.id === activeId) ?? lists.data?.[0];
  useEffect(() => {
    if (active) {
      setDraft(active);
      setWhen(active.publishAt ?? '');
    }
  }, [active]);
  const byId = useMemo(() => new Map((tracks.data ?? []).map((x) => [x.id, x])), [tracks.data]);
  const results = (tracks.data ?? [])
    .filter(
      (x) =>
        !draft?.trackIds.includes(x.id) &&
        `${x.title} ${x.artist}`.toLowerCase().includes(search.toLowerCase()),
    )
    .slice(0, 8);
  const save = async (status?: EditorialPlaylist['status']) => {
    if (!draft) return;
    const next = {
      ...draft,
      status: status ?? draft.status,
      publishAt:
        status === 'published'
          ? new Date().toISOString()
          : status === 'scheduled'
            ? when
            : draft.publishAt,
    };
    let saved: EditorialPlaylist;
    try {
      saved = (await api.update('playlists', draft.id, next)) ?? next;
    } catch (e) {
      toast.error(errorText(e, t));
      return;
    }
    qc.setQueryData<EditorialPlaylist[]>(['res', 'playlists'], (l) =>
      l?.map((p) => (p.id === saved.id ? saved : p)),
    );
    toast.success(
      status === 'scheduled'
        ? t('playlists.scheduled', { date: formatDateTime(next.publishAt!, locale) })
        : t('playlists.saved'),
    );
  };
  const create = async () => {
    const p: EditorialPlaylist = {
      id: `pl_${Date.now()}`,
      name: t('playlists.new'),
      description: '',
      trackIds: [],
      status: 'draft',
      publishAt: null,
      followers: 0,
    };
    try {
      // Haqiqiy id'ni server beradi: qatorni faqat javobdan olamiz, aks holda keyingi saqlash topilmaydi.
      const saved = await api.create('playlists', p);
      qc.setQueryData<EditorialPlaylist[]>(['res', 'playlists'], (l) => [
        saved,
        ...(l ?? []).filter((x) => x.id !== saved.id),
      ]);
      setActiveId(saved.id);
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  const total = draft?.trackIds.reduce((s, id) => s + (byId.get(id)?.durationSec ?? 0), 0) ?? 0;
  return (
    <>
      <PageHeader
        title={t('playlists.title')}
        description={t('playlists.subtitle')}
        actions={
          <Button variant="secondary" onClick={() => void create()}>
            <Plus /> {t('playlists.new')}
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)] 2xl:grid-cols-[280px_minmax(0,1fr)_340px]">
        <Card className="self-start overflow-hidden">
          <ul className="divide-y divide-line">
            {lists.isLoading && (
              <li className="p-4">
                <Skeleton className="h-24" />
              </li>
            )}
            {lists.data?.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setActiveId(p.id)}
                  aria-current={p.id === active?.id}
                  className={cn(
                    'flex w-full min-h-14 items-center gap-3 px-4 py-3 text-left',
                    p.id === active?.id ? 'bg-accent/[0.07]' : 'hover:bg-white/[0.03]',
                  )}
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-amber-500/40 to-orange-700/20">
                    <ListMusic className="size-4 text-white/70" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate text-sm font-medium text-fg">{p.name}</span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                      <StatusBadge status={p.status} />
                      {p.trackIds.length} · {formatCompact(p.followers, locale)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        {draft && (
          <Card>
            <CardBody className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('playlists.name')}>
                  <Input
                    value={draft.name}
                    maxLength={80}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                </Field>
                <Field label={t('playlists.description')}>
                  <Textarea
                    rows={1}
                    value={draft.description}
                    maxLength={300}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  />
                </Field>
              </div>
              <p className="text-sm text-fg-muted">
                {t('playlists.totalDuration', {
                  count: draft.trackIds.length,
                  duration: formatDuration(total),
                })}
              </p>
              {draft.trackIds.length ? (
                <SortableList
                  items={draft.trackIds}
                  getId={(id) => id}
                  onReorder={(ids) => setDraft({ ...draft, trackIds: ids })}
                  handleLabel={t('home.drag')}
                  render={(id, i) => {
                    const tr = byId.get(id);
                    return (
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span className="w-5 text-right text-xs tabular text-fg-subtle">
                          {i + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-fg">
                            {tr?.title ?? id}
                          </span>
                          <span className="block truncate text-xs text-fg-subtle">
                            {tr?.artist}
                          </span>
                        </span>
                        <span className="text-xs tabular text-fg-subtle">
                          {tr ? formatDuration(tr.durationSec) : ''}
                        </span>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`${t('common.remove')}: ${tr?.title ?? id}`}
                          onClick={() =>
                            setDraft({ ...draft, trackIds: draft.trackIds.filter((x) => x !== id) })
                          }
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    );
                  }}
                />
              ) : (
                <EmptyState icon={<ListMusic />} title={t('playlists.emptyTracks')} />
              )}
              <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-end">
                <Field label={t('playlists.publishAt')} className="sm:w-80">
                  <DateTimeInput value={when} onChange={setWhen} minDate={todayIn()} />
                </Field>
                <div className="flex flex-wrap gap-2 sm:ml-auto">
                  <Button variant="ghost" onClick={() => void save()}>
                    {t('common.save')}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={!when || Date.parse(when) < Date.now()}
                    onClick={() => void save('scheduled')}
                  >
                    <CalendarClock /> {t('playlists.schedule')}
                  </Button>
                  <Button disabled={!draft.trackIds.length} onClick={() => void save('published')}>
                    <Send /> {t('playlists.publishNow')}
                  </Button>
                </div>
              </div>
            </CardBody>
          </Card>
        )}
        <Card className="self-start lg:col-start-2 2xl:col-start-auto">
          <CardHeader title={t('playlists.addTracks')} />
          <CardBody className="flex flex-col gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
              <Input
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('playlists.searchTracks')}
                aria-label={t('playlists.searchTracks')}
              />
            </div>
            <ul className="flex flex-col">
              {results.map((x) => (
                <li
                  key={x.id}
                  className="flex items-center gap-2 rounded-md px-1 py-1.5 hover:bg-white/[0.03]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-fg">{x.title}</span>
                    <span className="block truncate text-xs text-fg-subtle">{x.artist}</span>
                  </span>
                  {x.explicit && <Badge className="px-1 py-0 text-[10px]">E</Badge>}
                  <Button
                    size="icon-sm"
                    variant="secondary"
                    aria-label={`${t('common.add')}: ${x.title}`}
                    disabled={!draft}
                    onClick={() =>
                      draft && setDraft({ ...draft, trackIds: [...draft.trackIds, x.id] })
                    }
                  >
                    <Plus />
                  </Button>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
