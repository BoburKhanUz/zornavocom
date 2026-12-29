'use client';

import { blendSkyPalette, mixRgb, oqimSky, type OqimSkyKey, type Rgb } from '@zornavo/brand';
import { useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils/cn';
import { getAudioAnalyser } from '@/stores/player-instance';
import { createSkyRenderer, type SkyRenderer } from './sky-renderer';
import { SKY_BINS, approach, bassOf, foldBytes, levelOf, syntheticSpectrum } from './spectrum';

export interface SkyProps {
  skyKey: OqimSkyKey;
  /** Joriy trek muqovasining dominant ranglari (ijroda aralashtiriladi). */
  cover?: readonly Rgb[] | null;
  /** Ijro ketyapti (energiya, spektr). */
  playing: boolean;
  /** Oqim faol, lekin pauzada — osmon xiralashadi. */
  paused?: boolean;
  /** Haqiqiy audio spektrini o'qish (asosiy hero). Ko'rinish (preview) uchun `false` — sintetik harakat. */
  audio?: boolean;
  /** Har kadrda spektr (masalan, kartadagi daraja indikatori uchun). */
  onFrame?(spectrum: Float32Array, level: number): void;
  className?: string;
  /** Render masshtabi (CSS piksellariga nisbatan); osmon yumshoq — 0.5 yetarli. */
  quality?: number;
}

const STATIC_T = 12;
/** Tinch holatda osmon sekin suzadi — 30 kadr yetarli (protsessor va batareya tejaladi); ijroda to'liq tezlik. */
const IDLE_FRAME_MS = 1000 / 30 - 2;
/** Birinchi kadr darhol chiziladi, harakat esa sahifa yuklanib bo'shagach boshlanadi. */
const IDLE_START_TIMEOUT_MS = 2500;

/**
 * "Kayfiyat osmoni": to'liq maydonli WebGL osmon. Hero ko'rinmasa yoki tab yashirin bo'lsa render to'xtaydi,
 * DPR cheklanadi, "harakatni kamaytirish" — bitta statik kadr. WebGL bo'lmasa — CSS gradient fallback.
 */
export function OqimSky({
  skyKey,
  cover,
  playing,
  paused = false,
  audio = true,
  onFrame,
  className,
  quality = 0.5,
}: SkyProps) {
  const reduce = useReducedMotion() ?? false;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [fallback, setFallback] = useState(false);
  const target = useRef({
    palette: blendSkyPalette(skyKey, playing ? cover : null),
    mix: playing ? 1 : 0,
    dim: paused ? 1 : 0,
  });
  target.current = {
    palette: blendSkyPalette(skyKey, playing || paused ? cover : null),
    mix: playing ? 1 : 0,
    dim: paused ? 1 : 0,
  };
  const frameCb = useRef(onFrame);
  frameCb.current = onFrame;
  const redraw = useRef<(() => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const r: SkyRenderer | null = createSkyRenderer(canvas);
    if (!r) {
      setFallback(true);
      return;
    }
    const st = {
      palette: target.current.palette.map((c) => [...c] as unknown as Rgb),
      mix: target.current.mix,
      dim: target.current.dim,
      level: 0,
      bass: 0,
    };
    const spec = new Float32Array(SKY_BINS);
    const calm = new Float32Array(SKY_BINS);
    let bytes: Uint8Array<ArrayBuffer> | null = null;
    let raf = 0;
    let last = -1;
    let visible = true;
    const t0 = performance.now();

    const size = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const k = dpr * quality;
      r.resize(
        Math.max(2, Math.min(1600, Math.round(rect.width * k))),
        Math.max(2, Math.min(1000, Math.round(rect.height * k))),
      );
    };
    const frame = (now: number, still = false) => {
      const t = still ? STATIC_T : (now - t0) / 1000;
      const dt = still || last < 0 ? 10 : t - last;
      last = t;
      const tg = target.current;
      st.mix = approach(st.mix, tg.mix, dt);
      st.dim = approach(st.dim, tg.dim, dt);
      st.palette = st.palette.map((c, i) =>
        mixRgb(c, tg.palette[i]!, 1 - Math.exp(-dt / 0.28)),
      ) as unknown as typeof st.palette;
      // spektr: haqiqiy (analyser) → aks holda sintetik; tinch holatda sekin "nafas"
      syntheticSpectrum(t * 0.3, calm);
      let live = false;
      if (audio && tg.mix > 0) {
        const an = getAudioAnalyser();
        if (an) {
          if (!bytes || bytes.length !== an.frequencyBinCount)
            bytes = new Uint8Array(an.frequencyBinCount);
          an.getByteFrequencyData(bytes);
          live = foldBytes(bytes, spec);
        }
      }
      if (!live) syntheticSpectrum(t, spec);
      for (let i = 0; i < SKY_BINS; i++) {
        const c = calm[i]! * 0.22 + 0.04;
        spec[i] = c + (spec[i]! - c) * st.mix;
      }
      st.level = levelOf(spec);
      st.bass = bassOf(spec);
      r.render({
        time: t,
        mix: st.mix,
        level: st.level,
        bass: st.bass,
        dim: st.dim,
        palette: st.palette as unknown as [Rgb, Rgb, Rgb],
      });
      frameCb.current?.(spec, st.level);
    };
    let drawn = 0;
    const loop = (now: number) => {
      if (target.current.mix > 0 || st.mix > 0.02 || now - drawn >= IDLE_FRAME_MS) {
        drawn = now;
        frame(now);
      }
      raf = visible ? requestAnimationFrame(loop) : 0;
    };
    const start = () => {
      if (reduce) return frame(0, true);
      if (!raf && visible && ready) {
        last = -1;
        raf = requestAnimationFrame(loop);
      }
    };
    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };
    redraw.current = () => reduce && frame(0, true);
    size();
    const ro = new ResizeObserver(() => {
      size();
      if (reduce || !raf) frame(performance.now(), reduce);
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = Boolean(e?.isIntersecting) && !document.hidden;
      if (visible) start();
      else stop();
    });
    io.observe(canvas);
    const onVis = () => {
      visible = !document.hidden;
      if (visible) start();
      else stop();
    };
    document.addEventListener('visibilitychange', onVis);
    const onLost = (e: Event) => {
      e.preventDefault();
      stop();
      setFallback(true);
    };
    canvas.addEventListener('webglcontextlost', onLost);
    let ready = false;
    frame(performance.now(), reduce);
    const go = () => {
      ready = true;
      start();
    };
    // Safari'da requestIdleCallback yo'q — qisqa kutish.
    const idle = window.requestIdleCallback?.(go, { timeout: IDLE_START_TIMEOUT_MS });
    const timer = idle === undefined ? window.setTimeout(go, 300) : undefined;
    return () => {
      if (idle !== undefined) window.cancelIdleCallback(idle);
      window.clearTimeout(timer);
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('webglcontextlost', onLost);
      redraw.current = null;
      r.dispose();
    };
  }, [reduce, audio, quality]);

  // Harakatsiz rejimda palitra/holat o'zgarsa — bitta kadr qayta chiziladi.
  useEffect(() => {
    redraw.current?.();
  }, [skyKey, cover, playing, paused]);

  const p = oqimSky[skyKey];
  return (
    <div
      aria-hidden
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
      data-sky={skyKey}
    >
      {fallback ? (
        <div
          className="absolute inset-0 transition-[background] duration-700"
          data-testid="oqim-sky-fallback"
          style={{
            background: `radial-gradient(70% 80% at 30% 20%, ${p.glow}99, transparent 60%), radial-gradient(70% 80% at 80% 60%, ${p.wave}aa, transparent 65%), radial-gradient(50% 60% at 55% 45%, ${p.accent}55, transparent 70%), ${p.base}`,
            opacity: paused ? 0.6 : 1,
          }}
        />
      ) : (
        <canvas ref={canvasRef} className="absolute inset-0 size-full" data-testid="oqim-sky" />
      )}
    </div>
  );
}
