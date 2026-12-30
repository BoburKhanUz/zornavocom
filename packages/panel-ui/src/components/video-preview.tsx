'use client';
import { useEffect, useRef, useState } from 'react';
import { attachAudioSource } from '../lib/hls-source';
import { cn } from '../lib/cn';

/** Yuklangan klipni panelda ko'rish: HLS (hls.js / Safari native) yoki oddiy fayl. Avtomatik boshlanmaydi. */
export function VideoPreview({
  src,
  label,
  errorLabel,
  className,
}: {
  src: string | null;
  label: string;
  errorLabel: string;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !src) return;
    setFailed(false);
    let cleanup: (() => void) | null = null;
    let cancelled = false;
    void attachAudioSource(el, src, undefined, () => {
      if (!cancelled) setFailed(true);
    }).then((c) => {
      if (cancelled) c();
      else cleanup = c;
    });
    return () => {
      cancelled = true;
      cleanup?.();
      el.removeAttribute('src');
      el.load();
    };
  }, [src]);
  return (
    <div className={cn('overflow-hidden rounded-lg border border-line bg-black', className)}>
      <video
        ref={ref}
        controls
        playsInline
        preload="metadata"
        aria-label={label}
        className="aspect-video max-h-[60vh] w-full object-contain"
        onError={() => {
          if (ref.current?.getAttribute('src')) setFailed(true);
        }}
      />
      {failed && (
        <p role="alert" className="px-3 py-2 text-sm text-red-300">
          {errorLabel}
        </p>
      )}
    </div>
  );
}
