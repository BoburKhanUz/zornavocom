'use client';

import { CircleMinus, ThumbsDown } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { IconButton } from '@/components/ui/icon-button';
import { ApiError } from '@/lib/api/errors';
import { usePlayer } from '@/stores/player-instance';
import { toast } from '@/stores/toast';
import { isOqimPlaying, rejectCurrent } from './oqim-store';
import { useOqimAccess } from './use-oqim-access';

/** Pleyer: oqim treki ijroda — "Yoqmadi" va "Bu oqimda kamroq" (Premium/sozlash huquqi bilan). */
export function OqimTrackActions({ size = 'sm' }: { size?: 'sm' | 'md' | 'lg' }) {
  const t = useTranslations('oqim');
  const router = useRouter();
  const active = usePlayer((s) => isOqimPlaying(s) && Boolean(s.queue[s.index]));
  const { canTune } = useOqimAccess();
  if (!active) return null;
  const run = (kind: 'dislike' | 'less_like_this') => {
    if (!canTune) {
      toast({ message: t('lockedTune'), action: { label: t('getPremium'), onClick: () => router.push('/premium') } });
      return;
    }
    void rejectCurrent(kind)
      .then(() => toast({ message: kind === 'dislike' ? t('dislikedToast') : t('lessToast') }))
      .catch((e) => {
        if (e instanceof ApiError && e.code === 'PREMIUM_REQUIRED') router.push('/premium');
      });
  };
  const icon = size === 'sm' ? 'size-[18px]' : 'size-5';
  return (
    <span role="group" aria-label={t('actionsLabel')} className="inline-flex items-center" data-testid="oqim-actions">
      <IconButton label={t('dislike')} size={size} onClick={() => run('dislike')} data-testid="oqim-dislike">
        <ThumbsDown className={icon} aria-hidden />
      </IconButton>
      <IconButton label={t('less')} size={size} onClick={() => run('less_like_this')} data-testid="oqim-less">
        <CircleMinus className={icon} aria-hidden />
      </IconButton>
    </span>
  );
}
