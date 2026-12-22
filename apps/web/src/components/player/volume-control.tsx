'use client';

import { Volume, Volume1, Volume2, VolumeX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { IconButton } from '@/components/ui/icon-button';
import { usePlayer } from '@/stores/player-instance';

export function VolumeControl() {
  const t = useTranslations('player');
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const setVolume = usePlayer((s) => s.setVolume);
  const toggleMute = usePlayer((s) => s.toggleMute);
  const effective = muted ? 0 : volume;
  const Icon =
    effective === 0 ? VolumeX : effective < 0.34 ? Volume : effective < 0.67 ? Volume1 : Volume2;
  return (
    <div className="flex items-center gap-1">
      <IconButton label={muted ? t('unmute') : t('mute')} onClick={toggleMute} size="sm">
        <Icon className="size-5" aria-hidden />
      </IconButton>
      <input
        type="range"
        className="zn-range w-24 xl:w-28"
        min={0}
        max={1}
        step={0.01}
        value={effective}
        aria-label={t('volume')}
        aria-valuetext={`${Math.round(effective * 100)}%`}
        style={{ '--fill': `${effective * 100}%` } as React.CSSProperties}
        onChange={(e) => setVolume(Number(e.target.value))}
      />
    </div>
  );
}
