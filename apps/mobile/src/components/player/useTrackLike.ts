import type { TrackSummary } from '@zornavo/shared';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { router } from 'expo-router';
import { useAuth } from '@/stores/auth';
import { useLibrary } from '@/stores/library';
import { toast } from '@/stores/toast';

/** Layk: optimistik yangilanish, xatoda qaytarish. Natija yurakchada ko'rinadi — alohida xabar yo'q. */
export function useTrackLike(track: TrackSummary | null) {
  const { t } = useTranslation();
  const liked = useLibrary((s) => (track ? s.likedIds.includes(track.id) : false));
  const toggleLike = useLibrary((s) => s.toggleLike);
  const status = useAuth((s) => s.status);

  const toggle = useCallback(() => {
    if (!track) return;
    if (status !== 'authed') {
      useAuth.getState().setPendingAction(() => void useLibrary.getState().toggleLike(track));
      router.push('/login');
      return;
    }
    toggleLike(track).catch(() => toast({ message: t('errors.generic'), tone: 'error' }));
  }, [track, status, toggleLike, t]);

  return { liked, toggle };
}
