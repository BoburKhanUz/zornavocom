import React from 'react';
import { AbsoluteFill, Img, staticFile, useVideoConfig } from 'remotion';

export const C = { bg: '#09090b', gold: '#facc15', amber: '#f59e0b', text: '#fafafa', dim: '#a1a1aa' };
export const FONT = 'ZnInter';
export const useFmt = () => {
  const { width, height } = useVideoConfig();
  return { w: width, h: height, tall: height > width };
};

export const Fonts: React.FC = () => (
  <style>{[
    ['ExtraBold', 800],
    ['SemiBold', 600],
    ['Medium', 500],
  ]
    .map(
      ([n, w]) =>
        `@font-face{font-family:${FONT};font-weight:${w};src:url(${staticFile(`fonts/InterDisplay-${n}.otf`)})}`,
    )
    .join('')}</style>
);

/** Plyonka donadorligi va chekka qorayishi — hamma sahnaga bitta "ob'ektiv". */
export const Lens: React.FC = () => (
  <>
    <AbsoluteFill
      style={{ background: 'radial-gradient(ellipse at 50% 50%, transparent 55%, rgba(0,0,0,.55) 100%)' }}
    />
    <AbsoluteFill style={{ opacity: 0.09, mixBlendMode: 'overlay' }}>
      <svg width="100%" height="100%">
        <filter id="grain">
          <feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="7" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#grain)" />
      </svg>
    </AbsoluteFill>
  </>
);

export const Glow: React.FC<{ x: number; y: number; r: number; c: string; o?: number; ry?: number }> = ({
  x,
  y,
  r,
  c,
  o = 1,
  ry,
}) => (
  <div
    style={{
      position: 'absolute',
      left: x - r,
      top: y - (ry ?? r),
      width: r * 2,
      height: (ry ?? r) * 2,
      opacity: o,
      background: `radial-gradient(closest-side, ${c}, transparent)`,
    }}
  />
);

/** Oltin Play — butun videoning qahramoni (yumaloq burchakli uchburchak). Yakunda logodagi haqiqiy shaklga almashadi. */
export const Play: React.FC<{ size: number; id: string }> = ({ size, id }) => (
  <svg viewBox="0 0 90 100" height={size} width={size * 0.9} style={{ display: 'block', overflow: 'visible' }}>
    <defs>
      <linearGradient id={id} x1="1" y1="0.1" x2="0" y2="1">
        <stop offset="0" stopColor="#fde047" />
        <stop offset=".5" stopColor={C.gold} />
        <stop offset="1" stopColor={C.amber} />
      </linearGradient>
    </defs>
    <path d="M12 12 L78 50 L12 88 Z" fill={`url(#${id})`} stroke={`url(#${id})`} strokeWidth={22} strokeLinejoin="round" />
  </svg>
);

/** Oltin ipak oqim: ko'p yupqa sinus tolalari. t — vaqt (soniya). */
export const Silk: React.FC<{
  w: number;
  h: number;
  t: number;
  amp: number;
  n?: number;
  spread: number;
  hue?: [string, string, string];
  blur?: number;
  o?: number;
  id: string;
  sw?: number;
}> = ({ w, h, t, amp, n = 46, spread, hue = ['#fde047', C.gold, '#ea580c'], blur = 0, o = 1, id, sw = 2 }) => (
  <svg
    width={w}
    height={h}
    style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', opacity: o, filter: blur ? `blur(${blur}px)` : undefined }}
  >
    <defs>
      <linearGradient id={id}>
        <stop offset="0" stopColor={hue[2]} stopOpacity="0" />
        <stop offset=".2" stopColor={hue[2]} />
        <stop offset=".5" stopColor={hue[0]} />
        <stop offset=".8" stopColor={hue[1]} />
        <stop offset="1" stopColor={hue[2]} stopOpacity="0" />
      </linearGradient>
    </defs>
    {Array.from({ length: n }, (_, i) => {
      const k = i / (n - 1);
      const pts = Array.from({ length: 61 }, (_, j) => {
        const u = j / 60;
        const env = 0.25 + 0.75 * Math.sin(Math.PI * u);
        const y =
          h / 2 +
          Math.sin(u * 5.2 + t * 1.1 + k * 1.5) * amp * env +
          Math.sin(u * 9.1 - t * 0.8 + k * 2.6) * amp * 0.28 * env +
          (k - 0.5) * spread * Math.cos(u * 4.1 + t * 0.6);
        return `${(u * w).toFixed(1)},${y.toFixed(1)}`;
      });
      return (
        <polyline
          key={i}
          points={pts.join(' ')}
          fill="none"
          stroke={`url(#${id})`}
          strokeWidth={sw * (0.6 + 0.8 * Math.abs(Math.sin(i * 1.7)))}
          opacity={0.16 + 0.6 * Math.pow(Math.sin(Math.PI * k), 2)}
        />
      );
    })}
  </svg>
);

/** 3D telefon: ekran — ilovaning haqiqiy surati. w — ekranda ko'rinadigan kenglik. */
export const Phone: React.FC<{
  src: string;
  w: number;
  rx?: number;
  ry?: number;
  rz?: number;
  glow?: string;
}> = ({ src, w, rx = 0, ry = 0, rz = 0, glow = 'rgba(250,204,21,.28)' }) => {
  const h = (w * 852) / 393;
  const b = w * 0.028;
  const R = w * 0.145;
  return (
    <div style={{ width: w, height: h, transformStyle: 'preserve-3d', transform: `rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)` }}>
      {Array.from({ length: 14 }, (_, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            inset: -b,
            borderRadius: R + b,
            transform: `translateZ(${-i * w * 0.0052}px)`,
            background: i === 0 ? '#050506' : `linear-gradient(120deg,#8a8a92,#2b2b30 30%,#5d5d66 60%,#1c1c20)`,
            boxShadow: i === 13 ? `0 ${w * 0.16}px ${w * 0.4}px rgba(0,0,0,.75), 0 0 ${w * 0.5}px ${glow}` : undefined,
          }}
        />
      ))}
      <div style={{ position: 'absolute', inset: 0, borderRadius: R, overflow: 'hidden', transform: 'translateZ(1px)' }}>
        <Img src={staticFile(`screens/${src}.png`)} style={{ width: '100%', height: '100%', display: 'block' }} />
        <div style={{ position: 'absolute', top: w * 0.034, left: '50%', width: w * 0.29, height: w * 0.08, marginLeft: -w * 0.145, borderRadius: w, background: '#000' }} />
        <div style={{ position: 'absolute', top: w * 0.045, left: w * 0.1, fontFamily: FONT, fontWeight: 600, fontSize: w * 0.042, color: '#fff' }}>9:41</div>
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(115deg, rgba(255,255,255,.13), transparent 32%)' }} />
      </div>
      <div style={{ position: 'absolute', inset: -b, borderRadius: R + b, transform: 'translateZ(1.5px)', boxShadow: `inset 0 0 0 ${Math.max(1.5, w * 0.004)}px rgba(255,255,255,.28)` }} />
    </div>
  );
};

export const T: React.FC<{ size: number; children: React.ReactNode; style?: React.CSSProperties; weight?: number }> = ({
  size,
  children,
  style,
  weight = 800,
}) => (
  <div
    style={{ fontFamily: FONT, fontWeight: weight, fontSize: size, lineHeight: 1.02, letterSpacing: -size * 0.034, color: C.text, ...style }}
  >
    {children}
  </div>
);
