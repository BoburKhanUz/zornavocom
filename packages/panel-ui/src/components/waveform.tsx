'use client';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { Pause, Play } from 'lucide-react';
import { computePeaks } from '../lib/audio';
import { attachAudioSource, isHlsUrl } from '../lib/hls-source';
import { formatDuration } from '../lib/format';
import { cn } from '../lib/cn';

export interface AudioPreviewHandle {
  toggle: () => void;
  seek: (sec: number) => void;
  seekBy: (delta: number) => void;
  audio: HTMLAudioElement | null;
}

/** Audio pleyer + waveform (bosib yoki ←/→ bilan siljitish). */
export const AudioPreview = forwardRef<
  AudioPreviewHandle,
  {
    src: string | null;
    label: string;
    bars?: number;
    className?: string;
    onTime?: (t: number) => void;
    height?: number;
    playLabel?: string;
    pauseLabel?: string;
  }
>(
  (
    {
      src,
      label,
      bars = 120,
      className,
      onTime,
      height = 56,
      playLabel = 'Play',
      pauseLabel = 'Pause',
    },
    ref,
  ) => {
    const audioRef = useRef<HTMLAudioElement>(null);
    const [peaks, setPeaks] = useState<number[] | null>(null);
    const [duration, setDuration] = useState(0);
    const [time, setTime] = useState(0);
    const [playing, setPlaying] = useState(false);

    useEffect(() => {
      setPeaks(null);
      setTime(0);
      setPlaying(false);
      if (!src) return;
      let cancelled = false;
      // HLS'dan peaks hisoblab bo'lmaydi (playlist, shifrlangan segmentlar) — taxminiy shakl.
      (isHlsUrl(src) ? Promise.reject(new Error('hls')) : computePeaks(src, bars))
        .then((r) => {
          if (!cancelled) {
            setPeaks(r.peaks);
            setDuration(r.duration);
          }
        })
        .catch(
          () =>
            !cancelled &&
            setPeaks(
              Array.from({ length: bars }, (_, i) => 0.3 + 0.5 * Math.abs(Math.sin(i * 0.37))),
            ),
        );
      return () => {
        cancelled = true;
      };
    }, [src, bars]);

    useEffect(() => {
      const a = audioRef.current;
      if (!a || !src) return;
      let cleanup: (() => void) | null = null;
      let cancelled = false;
      void attachAudioSource(a, src).then((c) => {
        if (cancelled) c();
        else cleanup = c;
      });
      return () => {
        cancelled = true;
        cleanup?.();
        a.removeAttribute('src');
        a.load();
      };
    }, [src]);

    const seek = (sec: number) => {
      const a = audioRef.current;
      if (!a) return;
      a.currentTime = Math.max(0, Math.min(sec, a.duration || duration));
      setTime(a.currentTime);
    };
    const toggle = () => {
      const a = audioRef.current;
      if (!a) return;
      if (a.paused) void a.play();
      else a.pause();
    };
    useImperativeHandle(ref, () => ({
      toggle,
      seek,
      seekBy: (d: number) => seek((audioRef.current?.currentTime ?? 0) + d),
      audio: audioRef.current,
    }));

    const onClick = (e: MouseEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      seek(((e.clientX - rect.left) / rect.width) * (duration || 0));
    };
    const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'ArrowRight') seek(time + 5);
      else if (e.key === 'ArrowLeft') seek(time - 5);
      else if (e.key === 'Home') seek(0);
      else return;
      e.preventDefault();
    };
    const progress = duration ? time / duration : 0;

    return (
      <div className={cn('flex items-center gap-3', className)}>
        <audio
          ref={audioRef}
          preload="auto"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onLoadedMetadata={(e) =>
            Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)
          }
          onTimeUpdate={(e) => {
            setTime(e.currentTarget.currentTime);
            onTime?.(e.currentTarget.currentTime);
          }}
        />
        <button
          type="button"
          onClick={toggle}
          disabled={!src}
          aria-label={playing ? pauseLabel : playLabel}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-accent-fg transition-transform hover:scale-105 disabled:opacity-40"
        >
          {playing ? (
            <Pause className="size-5" fill="currentColor" />
          ) : (
            <Play className="ml-0.5 size-5" fill="currentColor" />
          )}
        </button>
        <div className="min-w-0 flex-1">
          <div
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(time)}
            aria-valuetext={`${formatDuration(time)} / ${formatDuration(duration)}`}
            onClick={onClick}
            onKeyDown={onKey}
            className="flex cursor-pointer items-center gap-[2px]"
            style={{ height }}
          >
            {(peaks ?? Array.from({ length: bars }, () => 0.15)).map((p, i) => (
              <span
                key={i}
                className={cn(
                  'flex-1 rounded-full transition-colors',
                  !peaks && 'animate-pulse',
                  i / bars < progress ? 'bg-accent' : 'bg-white/20',
                )}
                style={{ height: `${Math.max(6, p * 100)}%` }}
              />
            ))}
          </div>
          <div className="tabular mt-1 flex justify-between text-[11px] text-fg-subtle">
            <span>{formatDuration(time)}</span>
            <span>{formatDuration(duration)}</span>
          </div>
        </div>
      </div>
    );
  },
);
AudioPreview.displayName = 'AudioPreview';
