import React from 'react';
import { Easing, interpolate } from 'remotion';
import { FONT, C } from './kit';

export const OUT = Easing.bezier(0.16, 1, 0.3, 1);
export const IO = Easing.bezier(0.65, 0, 0.35, 1);
export const IN = Easing.bezier(0.6, 0, 0.9, 0.3);
export const BACK = Easing.bezier(0.3, 1.45, 0.5, 1);
/** t vaqt oralig'ida a → b, chegaradan chiqmaydi. */
export const ez = (t: number, t0: number, t1: number, a: number, b: number, e: (n: number) => number = OUT) =>
  interpolate(t, [t0, t1], [a, b], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Takrorlanuvchan "tasodif": kadrlar har doim bir xil chiqadi. */
export const rnd = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
/** Musiqa zarbasi: tushgan lahzada 1, keyingi zarbagacha so'nadi. */
export const BEAT = 60 / 121.98;
export const beat = (t: number, from: number) => (t < from ? 0 : Math.exp((-((t - from) % BEAT) / BEAT) * 4));

/** Harfma-harf niqob ostidan ko'tariladigan matn. `out` — chiqish vaqti. */
export const Rise: React.FC<{
  t: number;
  at: number;
  out?: number;
  text: string;
  size: number;
  color?: string;
  weight?: number;
  step?: number;
  dur?: number;
  by?: 'char' | 'word';
  style?: React.CSSProperties;
}> = ({ t, at, out, text, size, color = C.text, weight = 800, step = 0.028, dur = 0.75, by = 'char', style }) => {
  if (t < at || (out !== undefined && t > out + 0.6)) return null;
  const parts = by === 'char' ? Array.from(text) : text.split(' ');
  return (
    <div style={{ display: 'flex', whiteSpace: 'pre', fontFamily: FONT, fontWeight: weight, fontSize: size, lineHeight: 1.18, letterSpacing: -size * 0.034, color, ...style }}>
      {parts.map((p, i) => {
        const y = ez(t, at + i * step, at + i * step + dur, 112, 0);
        const o = out === undefined ? 0 : ez(t, out + i * step * 0.35, out + i * step * 0.35 + 0.3, 0, -112, IN);
        return (
          <span key={i} style={{ display: 'inline-block', overflow: 'hidden', padding: '0 .05em', margin: '0 -.05em' }}>
            <span style={{ display: 'inline-block', transform: `translateY(${y + o}%)` }}>
              {p}
              {by === 'word' && i < parts.length - 1 ? ' ' : ''}
            </span>
          </span>
        );
      })}
    </div>
  );
};
