'use client';
import { use } from 'react';
import { Heart, ListMusic, Lock, Music, Users } from 'lucide-react';
import { Card, CardBody, CardHeader, KpiCard, PageHeader, Skeleton, formatRelative } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useResource } from '@/lib/hooks';

export default function ViewAsUser({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t, locale } = useT();
  const users = useResource('users');
  const tracks = useResource('tracks');
  const u = users.data?.find((x) => x.id === id);
  if (!u || !tracks.data) return <Skeleton className="h-96 rounded-xl" />;
  const seed = Number(id.slice(-2));
  const recent = tracks.data.slice(seed % 20, (seed % 20) + 8);
  return (
    <>
      <PageHeader title={t('users.viewAsTitle', { name: u.name })} description={t('users.readonly')} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label={t('users.likedTracks')} value={40 + seed * 3} icon={<Heart />} />
        <KpiCard label={t('users.playlistsCount')} value={seed % 7} icon={<ListMusic />} />
        <KpiCard label={t('users.following')} value={seed % 23} icon={<Users />} />
        <KpiCard label={t('cols.streams')} value={u.streams30d} icon={<Music />} />
      </div>
      <Card className="mt-4">
        <CardHeader title={t('users.listening')} action={<Lock className="size-4 text-fg-subtle" aria-label={t('users.readonly')} />} />
        <ul className="divide-y divide-line">
          {recent.map((tr, i) => (
            <li key={tr.id} className="flex items-center gap-3 px-5 py-3">
              <span className="size-10 shrink-0 rounded-md bg-gradient-to-br from-white/15 to-white/[0.02]" aria-hidden />
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-fg">{tr.title}</span><span className="block truncate text-xs text-fg-subtle">{tr.artist}</span></span>
              <span className="text-xs text-fg-subtle">{formatRelative(new Date(Date.now() - (i * 47 + 5) * 60_000), locale)}</span>
            </li>
          ))}
        </ul>
        <CardBody className="border-t border-line text-xs text-fg-subtle">{t('session.impersonating', { name: u.name })}</CardBody>
      </Card>
    </>
  );
}
