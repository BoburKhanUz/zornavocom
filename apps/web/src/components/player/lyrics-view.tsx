'use client';

import { useReducedMotion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef } from 'react';
import type { Lyrics } from '@/lib/api/schemas';
import { cn } from '@/lib/utils/cn';
import { usePlayer } from '@/stores/player-instance';

export function activeLineIndex(lines: Lyrics['lines'], positionMs: number): number {
  let idx = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i]!.timeMs;
    if (t !== null && t <= positionMs) idx = i;
  }
  return idx;
}

interface LyricsViewProps {
  lyrics: Lyrics;
  trackId: string;
  onPlayRequest?(): void;
  className?: string;
  size?: 'md' | 'lg';
}

/** Oddiy va sinxron (karaoke) matn. Sinxron bo'lsa joriy qator ajratiladi, qatorni bosish — seek. */
export function LyricsView({
  lyrics,
  trackId,
  onPlayRequest,
  className,
  size = 'md',
}: LyricsViewProps) {
  const t = useTranslations('track');
  const isCurrent = usePlayer((s) => s.queue[s.index]?.track.id === trackId);
  const position = usePlayer((s) => (s.queue[s.index]?.track.id === trackId ? s.position : -1));
  const seek = usePlayer((s) => s.seek);
  const play = usePlayer((s) => s.play);
  const reduced = useReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const active = useMemo(
    () => (lyrics.synced && position >= 0 ? activeLineIndex(lyrics.lines, position * 1000) : -1),
    [lyrics, position],
  );

  useEffect(() => {
    if (active < 0) return;
    const c = containerRef.current;
    const el = c?.querySelector<HTMLElement>(`[data-line="${active}"]`);
    if (!c || !el) return;
    c.scrollTo({
      top: el.offsetTop - c.clientHeight / 2 + el.clientHeight / 2,
      behavior: reduced ? 'auto' : 'smooth',
    });
  }, [active, reduced]);

  const big = size === 'lg';
  return (
    <div className={className}>
      {lyrics.synced && (
        <p className="mb-3 text-xs font-medium text-fg-3">
          {isCurrent ? t('syncedHint') : t('playToSync')}
        </p>
      )}
      <div
        ref={containerRef}
        className={cn(
          'no-scrollbar relative overflow-y-auto overscroll-contain',
          lyrics.synced ? 'max-h-[min(60vh,560px)] py-[12%]' : '',
        )}
        style={
          lyrics.synced
            ? { maskImage: 'linear-gradient(transparent, black 18%, black 82%, transparent)' }
            : undefined
        }
      >
        {lyrics.lines.map((line, i) => {
          const text = line.text.trim();
          if (!lyrics.synced) {
            return text ? (
              <p
                key={i}
                className={cn(
                  'leading-relaxed text-fg',
                  big ? 'text-2xl font-bold' : 'text-lg font-semibold',
                )}
              >
                {text}
              </p>
            ) : (
              <div key={i} className="h-5" />
            );
          }
          const state =
            active < 0 ? 'idle' : i === active ? 'active' : i < active ? 'past' : 'future';
          return (
            <button
              key={i}
              type="button"
              data-line={i}
              aria-current={state === 'active' ? 'true' : undefined}
              onClick={() => {
                if (isCurrent && line.timeMs !== null) {
                  seek(line.timeMs / 1000);
                  void play();
                } else onPlayRequest?.();
              }}
              className={cn(
                'block w-full origin-left rounded-lg py-1.5 text-left font-bold tracking-tight transition-all duration-300',
                big ? 'text-2xl sm:text-3xl' : 'text-xl sm:text-2xl',
                state === 'active' && 'scale-[1.02] text-fg',
                state === 'past' && 'text-fg/45 hover:text-fg/70',
                state === 'future' && 'text-fg/30 hover:text-fg/60',
                state === 'idle' && 'text-fg/70 hover:text-fg',
              )}
            >
              {text || '♪'}
            </button>
          );
        })}
      </div>
    </div>
  );
}
