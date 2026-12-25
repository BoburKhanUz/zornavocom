'use client';
import { use, useEffect, useState } from 'react';
import { Heart, ListMusic, Lock, Music, Users } from 'lucide-react';
import {
  Card,
  CardBody,
  CardHeader,
  KpiCard,
  PageHeader,
  Skeleton,
  formatRelative,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi, type ViewAsData } from '@/lib/api';
import { useResource } from '@/lib/hooks';

interface ViewModel {
  name: string;
  liked: number;
  playlists: number;
  following: number;
  streams: number;
  recent: { id: string; title: string; subtitle: string; at: Date }[];
}

/** Haqiqiy API: view-as sessiyasi (audit, muddatli, faqat o'qish); sahifadan chiqilganda yopiladi. */
function useRealViewAs(id: string, reason: string) {
  const api = getApi();
  const [data, setData] = useState<ViewAsData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!api.viewAs) return;
    let end: (() => Promise<void>) | null = null;
    let cancelled = false;
    api.viewAs(id, reason).then(
      (r) => {
        end = r.end;
        if (cancelled) void r.end();
        else setData(r.data);
      },
      () => setFailed(true),
    );
    return () => {
      cancelled = true;
      if (end) void end();
    };
  }, [api, id, reason]);
  return { enabled: Boolean(api.viewAs), data, failed };
}

export default function ViewAsUser({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t, locale } = useT();
  const real = useRealViewAs(id, t('users.viewAsTitle', { name: id }));
  const users = useResource('users');
  const tracks = useResource('tracks');
  const u = users.data?.find((x) => x.id === id);

  let vm: ViewModel | null = null;
  if (real.enabled) {
    if (real.data) {
      const d = real.data;
      vm = {
        name: d.profile.displayName,
        liked: d.library.likedTracks,
        playlists: d.library.playlists.length,
        following: d.library.followedArtists,
        streams: u?.streams30d ?? d.recentlyPlayed.length,
        recent: d.recentlyPlayed.map((r) => ({
          id: `${r.trackId}-${r.at}`,
          title: r.title,
          subtitle: '',
          at: new Date(r.at),
        })),
      };
    }
  } else if (u && tracks.data) {
    // Mock rejim: namunaviy ma'lumot
    const seed = Number(id.slice(-2));
    vm = {
      name: u.name,
      liked: 40 + seed * 3,
      playlists: seed % 7,
      following: seed % 23,
      streams: u.streams30d,
      recent: tracks.data
        .slice(seed % 20, (seed % 20) + 8)
        .map((tr, i) => ({
          id: tr.id,
          title: tr.title,
          subtitle: tr.artist,
          at: new Date(Date.now() - (i * 47 + 5) * 60_000),
        })),
    };
  }
  if (real.failed)
    return <PageHeader title={t('common.error')} description={t('users.readonly')} />;
  if (!vm) return <Skeleton className="h-96 rounded-xl" />;
  return (
    <>
      <PageHeader
        title={t('users.viewAsTitle', { name: vm.name })}
        description={t('users.readonly')}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label={t('users.likedTracks')} value={vm.liked} icon={<Heart />} />
        <KpiCard label={t('users.playlistsCount')} value={vm.playlists} icon={<ListMusic />} />
        <KpiCard label={t('users.following')} value={vm.following} icon={<Users />} />
        <KpiCard label={t('cols.streams')} value={vm.streams} icon={<Music />} />
      </div>
      <Card className="mt-4">
        <CardHeader
          title={t('users.listening')}
          action={<Lock className="size-4 text-fg-subtle" aria-label={t('users.readonly')} />}
        />
        <ul className="divide-y divide-line">
          {vm.recent.map((tr) => (
            <li key={tr.id} className="flex items-center gap-3 px-5 py-3">
              <span
                className="size-10 shrink-0 rounded-md bg-gradient-to-br from-white/15 to-white/[0.02]"
                aria-hidden
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-fg">{tr.title}</span>
                {tr.subtitle && (
                  <span className="block truncate text-xs text-fg-subtle">{tr.subtitle}</span>
                )}
              </span>
              <span className="text-xs text-fg-subtle">{formatRelative(tr.at, locale)}</span>
            </li>
          ))}
        </ul>
        <CardBody className="border-t border-line text-xs text-fg-subtle">
          {t('session.impersonating', { name: vm.name })}
        </CardBody>
      </Card>
    </>
  );
}
