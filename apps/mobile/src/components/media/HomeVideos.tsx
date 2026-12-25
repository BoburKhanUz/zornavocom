import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '@/api';
import { VideoShelf } from './VideoCard';

/** Bosh sahifa: yangi kliplar qatori (`GET /videos`; bo'sh bo'lsa ko'rsatilmaydi). */
export function HomeVideos() {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ['videos', 'home'],
    queryFn: () => api.videos.list({ limit: 12 }),
    staleTime: 5 * 60_000,
  });
  return <VideoShelf title={t('media.homeVideos')} videos={q.data?.items ?? []} />;
}
