'use client';

import type Hls from 'hls.js';
import { Pause, Play } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { hlsXhrSetup } from '@/lib/audio/hls-xhr';
import { getPlayerStore } from '@/stores/player-instance';
import { cn } from '@/lib/utils/cn';
import { presaleApi } from './presale-api';

/**
 * 30 soniyalik parcha: server alohida qisqa, shifrlangan HLS rendition beradi (to'liq oqimni klientda kesish yo'q).
 * Ijro — hls.js (MSE, `blob:` manba), AES kalit so'roviga grant tokeni sarlavhada qo'shiladi. Hech qachon
 * to'g'ridan-to'g'ri audio fayl manbasi emas; grant faqat tugma bosilganda olinadi (sahifa HTML'ida havola yo'q).
 */
export function PreviewPlayer({
  presaleId,
  seconds,
  className,
}: {
  presaleId: string;
  seconds: number;
  className?: string;
}) {
  const t = useTranslations('presale');
  const audioRef = useRef<HTMLAudioElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const tokenRef = useRef<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'playing' | 'paused' | 'error'>('idle');
  const [progress, setProgress] = useState(0);

  useEffect(
    () => () => {
      hlsRef.current?.destroy();
      hlsRef.current = null;
    },
    [],
  );

  const start = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (state === 'playing') {
      el.pause();
      return;
    }
    if (state === 'paused') {
      void el.play();
      return;
    }
    setState('loading');
    try {
      const grant = await presaleApi().preview(presaleId);
      tokenRef.current = grant.keyToken.token;
      getPlayerStore().getState().pause();
      const { default: HlsCtor } = await import('hls.js');
      if (HlsCtor.isSupported()) {
        const hls = new HlsCtor({
          enableWorker: true,
          xhrSetup: hlsXhrSetup(undefined, () => tokenRef.current),
        });
        hlsRef.current = hls;
        hls.on(HlsCtor.Events.ERROR, (_e, data) => {
          if (data.fatal) setState('error');
        });
        hls.loadSource(grant.url);
        hls.attachMedia(el);
      } else if (el.canPlayType('application/vnd.apple.mpegurl')) {
        // Eski Safari (MSE yo'q): native HLS kalit so'roviga sarlavha qo'sha olmaydi — docs/PRESALE.md.
        el.src = grant.url;
      } else {
        setState('error');
        return;
      }
      await el.play();
    } catch {
      setState('error');
    }
  };

  const playing = state === 'playing';
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <button
        type="button"
        onClick={() => void start()}
        disabled={state === 'loading' || state === 'error'}
        aria-label={playing ? t('previewPause') : t('previewPlay')}
        className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-white text-bg transition-transform active:scale-95 disabled:opacity-50"
      >
        {playing ? (
          <Pause className="size-5" aria-hidden />
        ) : (
          <Play className="ml-0.5 size-5" aria-hidden />
        )}
      </button>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">
          {state === 'error' ? t('previewUnavailable') : t('preview', { seconds })}
        </p>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: `${Math.min(100, progress * 100)}%` }}
          />
        </div>
      </div>
      <audio
        ref={audioRef}
        preload="none"
        className="hidden"
        onPlay={() => setState('playing')}
        onPause={() => setState((s) => (s === 'playing' ? 'paused' : s))}
        onEnded={() => {
          setState('paused');
          setProgress(0);
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setProgress(el.currentTime / seconds);
          if (el.currentTime >= seconds) el.pause();
        }}
      />
    </div>
  );
}
