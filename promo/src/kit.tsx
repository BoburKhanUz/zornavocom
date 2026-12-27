import React, { useLayoutEffect, useRef } from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';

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
export const Lens: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <>
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 50%, transparent 55%, rgba(0,0,0,.5) 100%)' }} />
      <AbsoluteFill
        style={{
          opacity: 0.075,
          mixBlendMode: 'overlay',
          backgroundImage: `url(${staticFile('brand/grain.png')})`,
          backgroundPosition: `${(f * 173) % 512}px ${(f * 291) % 512}px`,
        }}
      />
    </>
  );
};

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

/** Oltin Play — butun videoning qahramoni. `dot`: 0 — uchburchak, 1 — doira (nuqta). */
export const Play: React.FC<{ size: number; id: string; dot?: number }> = ({ size, id, dot = 0 }) => {
  // dot=1 da uchala nuqta ustma-ust tushib, brauzer nol uzunlikdagi chiziqni chizmaydi — nuqta yo'qolardi.
  if (dot > 0.985) return <div style={{ width: size, height: size, borderRadius: size, background: `linear-gradient(215deg, #fde047, ${C.gold} 50%, ${C.amber})` }} />;
  const c = [mix2(37, 50, dot), 50];
  const p = [
    [12, 12],
    [78, 50],
    [12, 88],
  ].map(([x, y]) => `${mix2(x, c[0], dot)} ${mix2(y, c[1], dot)}`);
  return (
    <svg viewBox="0 0 100 100" height={size} width={size} style={{ display: 'block', overflow: 'visible' }}>
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="90" y1="10" x2="10" y2="95">
          <stop offset="0" stopColor="#fde047" />
          <stop offset=".5" stopColor={C.gold} />
          <stop offset="1" stopColor={C.amber} />
        </linearGradient>
      </defs>
      <path d={`M${p.join(' L')} Z`} fill={`url(#${id})`} stroke={`url(#${id})`} strokeWidth={mix2(22, 100, dot)} strokeLinejoin="round" />
    </svg>
  );
};
const mix2 = (a: number, b: number, k: number) => a + (b - a) * k;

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
  sw?: number;
}> = ({ w, h, t, amp, n = 46, spread, hue = ['#fde047', C.gold, '#ea580c'], blur = 0, o = 1, sw = 2 }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  // Canvas: bir kadrda 64 ta SVG chiziqdan ancha tez chiziladi. Chekkada PAD — amplituda balandlikdan oshsa kesilmaydi.
  const PAD = Math.round(h * 0.35);
  useLayoutEffect(() => {
    const c = ref.current?.getContext('2d');
    if (!c) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h + PAD * 2);
    c.translate(0, PAD);
    const g = c.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, `${hue[2]}00`);
    g.addColorStop(0.2, hue[2]);
    g.addColorStop(0.5, hue[0]);
    g.addColorStop(0.8, hue[1]);
    g.addColorStop(1, `${hue[2]}00`);
    c.strokeStyle = g;
    c.lineJoin = 'round';
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1);
      c.globalAlpha = 0.16 + 0.6 * Math.pow(Math.sin(Math.PI * k), 2);
      c.lineWidth = sw * (0.6 + 0.8 * Math.abs(Math.sin(i * 1.7)));
      c.beginPath();
      for (let j = 0; j <= 90; j++) {
        const u = j / 90;
        const env = 0.25 + 0.75 * Math.sin(Math.PI * u);
        c.lineTo(
          u * w,
          h / 2 +
            Math.sin(u * 5.2 + t * 1.1 + k * 1.5) * amp * env +
            Math.sin(u * 9.1 - t * 0.8 + k * 2.6) * amp * 0.28 * env +
            (k - 0.5) * spread * Math.cos(u * 4.1 + t * 0.6),
        );
      }
      c.stroke();
    }
  });
  return (
    <canvas
      ref={ref}
      width={Math.round(w)}
      height={Math.round(h + PAD * 2)}
      style={{ position: 'absolute', left: 0, top: -PAD, opacity: o, filter: blur ? `blur(${blur}px)` : undefined }}
    />
  );
};

/** 3D telefon: ekran — ilovaning haqiqiy surati. w — ekranda ko'rinadigan kenglik. */
export const Phone: React.FC<{
  src: string;
  w: number;
  rx?: number;
  ry?: number;
  rz?: number;
  glow?: string;
  origin?: string;
  children?: React.ReactNode;
}> = ({ src, w, origin, children, rx = 0, ry = 0, rz = 0, glow = 'rgba(250,204,21,.28)' }) => {
  const h = (w * 852) / 393;
  const b = w * 0.028;
  const R = w * 0.145;
  // Yon qirra qatlamlari: yaqin planda (yuz to'g'ridan) ko'rinmaydi — render tezligi uchun kamaytiriladi.
  const N = w > 1100 ? 2 : 9;
  return (
    <div style={{ width: w, height: h, transformStyle: 'preserve-3d', transformOrigin: origin, transform: `rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)` }}>
      {Array.from({ length: N }, (_, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            inset: -b,
            borderRadius: R + b,
            transform: `translateZ(${(-i * w * 0.068) / (N - 1)}px)`,
            background: i === 0 ? '#050506' : `linear-gradient(120deg,#8a8a92,#2b2b30 30%,#5d5d66 60%,#1c1c20)`,
            boxShadow: i === N - 1 ? `0 ${w * 0.16}px ${w * 0.4}px rgba(0,0,0,.75), 0 0 ${w * 0.5}px ${glow}` : undefined,
          }}
        />
      ))}
      <div style={{ position: 'absolute', inset: 0, borderRadius: R, overflow: 'hidden', transform: 'translateZ(1px)' }}>
        <Img src={staticFile(`screens/${src}.png`)} style={{ width: '100%', height: '100%', display: 'block' }} />
        {children}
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
