'use client';

import { Repeat, Repeat1, Shuffle, SkipBack, SkipForward } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { IconButton } from '@/components/ui/icon-button';
import { PlayButton } from '@/components/ui/play-button';
import { cn } from '@/lib/utils/cn';
import { getPlayerStore, usePlayer } from '@/stores/player-instance';

function Dot({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-accent transition-opacity',
        on ? 'opacity-100' : 'opacity-0',
      )}
    />
  );
}

export function PlayerControls({
  size = 'md',
  className,
}: {
  size?: 'md' | 'lg';
  className?: string;
}) {
  const t = useTranslations('player');
  const isPlaying = usePlayer((s) => s.isPlaying);
  const isBuffering = usePlayer((s) => s.isBuffering && s.isPlaying);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const hasTrack = usePlayer((s) => s.index >= 0);
  const { togglePlay, next, prev, toggleShuffle, cycleRepeat } = getPlayerStore().getState();
  const lg = size === 'lg';
  const icon = lg ? 'size-6' : 'size-5';

  return (
    <div
      className={cn('flex items-center justify-center', lg ? 'gap-4 sm:gap-6' : 'gap-2', className)}
    >
      <IconButton
        label={shuffle ? t('shuffleOff') : t('shuffleOn')}
        aria-pressed={shuffle}
        active={shuffle}
        onClick={toggleShuffle}
        size={lg ? 'lg' : 'sm'}
      >
        <Shuffle className={cn(lg ? 'size-6' : 'size-[18px]')} aria-hidden />
        <Dot on={shuffle} />
      </IconButton>
      <IconButton
        label={t('previous')}
        onClick={() => void prev()}
        disabled={!hasTrack}
        size={lg ? 'lg' : 'sm'}
        className="text-fg"
      >
        <SkipBack className={cn(icon, 'fill-current')} aria-hidden />
      </IconButton>
      <PlayButton
        playing={isPlaying}
        loading={isBuffering}
        onClick={() => void togglePlay()}
        label={isPlaying ? t('pause') : t('play')}
        size={lg ? 'xl' : 'sm'}
        variant={lg ? 'accent' : 'white'}
        className={cn(!lg && 'size-10')}
      />
      <IconButton
        label={t('next')}
        onClick={() => void next()}
        disabled={!hasTrack}
        size={lg ? 'lg' : 'sm'}
        className="text-fg"
      >
        <SkipForward className={cn(icon, 'fill-current')} aria-hidden />
      </IconButton>
      <IconButton
        label={
          repeat === 'off' ? t('repeatOff') : repeat === 'all' ? t('repeatAll') : t('repeatOne')
        }
        aria-pressed={repeat !== 'off'}
        active={repeat !== 'off'}
        onClick={cycleRepeat}
        size={lg ? 'lg' : 'sm'}
      >
        {repeat === 'one' ? (
          <Repeat1 className={cn(lg ? 'size-6' : 'size-[18px]')} aria-hidden />
        ) : (
          <Repeat className={cn(lg ? 'size-6' : 'size-[18px]')} aria-hidden />
        )}
        <Dot on={repeat !== 'off'} />
      </IconButton>
    </div>
  );
}
