'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { api } from '@/lib/api';
import { VideoRow } from './video-card';

const RingtoneList = dynamic(() => import('./ringtones').then((x) => x.RingtoneList), {
  ssr: false,
});

/** Trek yoki artist sahifasidagi kliplar va ringtonlar (bo'sh bo'lsa hech narsa ko'rsatilmaydi; xato — jim). */
export function MediaExtras({ kind, id }: { kind: 'track' | 'artist'; id: string }) {
  const t = useTranslations(kind);
  const videos = useQuery({
    queryKey: [kind, id, 'videos'],
    queryFn: () => (kind === 'track' ? api.videos.forTrack(id) : api.videos.forArtist(id)),
    staleTime: 5 * 60_000,
  });
  const ringtones = useQuery({
    queryKey: [kind, id, 'ringtones'],
    queryFn: () => (kind === 'track' ? api.ringtones.forTrack(id) : api.ringtones.forArtist(id)),
    staleTime: 5 * 60_000,
  });
  if (!videos.data?.length && !ringtones.data?.length) return null;
  return (
    <div className="space-y-10">
      {videos.data && <VideoRow title={t('videos')} videos={videos.data} id={`${kind}-videos`} />}
      {!!ringtones.data?.length && (
        <RingtoneList title={t('ringtones')} ringtones={ringtones.data} id={`${kind}-ringtones`} />
      )}
    </div>
  );
}
