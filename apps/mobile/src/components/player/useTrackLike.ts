import type { TrackSummary } from '@zornavo/shared';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { router } from 'expo-router';
import { useAuth } from '@/stores/auth';
import { useLibrary } from '@/stores/library';
import { toast } from '@/stores/toast';

/** Layk: optimistik yangilanish, xatoda qaytarish va "Bekor qilish" bilan toast. */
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
    toggleLike(track)
      .then((nowLiked) =>
        toast({
          message: nowLiked ? t('toast.liked') : t('toast.unliked'),
          tone: 'success',
          actionLabel: t('common.undo'),
          onAction: () =>
            void useLibrary
              .getState()
              .toggleLike(track)
              .catch(() => undefined),
        }),
      )
      .catch(() => toast({ message: t('errors.generic'), tone: 'error' }));
  }, [track, status, toggleLike, t]);

  return { liked, toggle };
}
