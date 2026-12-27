import React from 'react';
import { AbsoluteFill } from 'remotion';
import tl from '../storyboard/timeline.json';
import { BACK, beat, BEAT, ez, IN, IO, mix, OUT, Rise, rnd } from './anim';
import { C, FONT, Glow, Phone, T, useFmt } from './kit';

const Q = tl.cues;

const ICONS = {
  road: (
    <>
      <path d="M5 11l1.6-4.7A2 2 0 0 1 8.5 5h7a2 2 0 0 1 1.9 1.3L19 11" />
      <path d="M5 11h14a1.5 1.5 0 0 1 1.5 1.5V17H3.5v-4.5A1.5 1.5 0 0 1 5 11z" />
      <path d="M5 17v2M19 17v2" />
      <circle cx="7.3" cy="14" r=".9" />
      <circle cx="16.7" cy="14" r=".9" />
    </>
  ),
  work: (
    <>
      <path d="M12 7v14" />
      <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
    </>
  ),
  sport: (
    <path d="M8.5 14.500A2.5 2.5 0 0 0 11 12c0-1.380-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.500a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.500z" />
  ),
};
// Ranglar va yorliqlar ilovadagi "Mashg'ulot" kartalaridan.
const MOODS = [
  { k: 'road' as const, at: Q.road, word: 'Yoʻlda', label: 'Yoʻlda', g: '#eab308, #0ea5e9 52%, #020617', bg: '#0c4a6e', hot: '#38bdf8' },
  { k: 'work' as const, at: Q.work, word: 'Ishda', label: 'Ish/Oʻqish', g: '#14b8a6, #0f766e 48%, #021a17', bg: '#115e59', hot: '#2dd4bf' },
  { k: 'sport' as const, at: Q.sport, word: 'Sportda', label: 'Sport', g: '#f97316, #ef4444 50%, #2a0505', bg: '#9a3412', hot: '#fb923c' },
];

const Pattern: React.FC<{ k: string; t: number; at: number; hot: string; cx: number; cy: number }> = ({ k, t, at, hot, cx, cy }) => {
  const { w, h } = useFmt();
  const R = Math.hypot(w, h) * 0.75;
  if (k === 'road')
    return (
      <svg width={w} height={h} style={{ position: 'absolute' }}>
        {Array.from({ length: 70 }, (_, i) => {
          const a = rnd(i) * Math.PI * 2;
          const p = (rnd(i + 50) + t * 1.15) % 1;
          const r0 = R * p * p;
          const r1 = r0 + R * 0.28 * p;
          return <line key={i} x1={cx + Math.cos(a) * r0} y1={cy + Math.sin(a) * r0} x2={cx + Math.cos(a) * r1} y2={cy + Math.sin(a) * r1} stroke={i % 5 ? '#e0f2fe' : C.gold} strokeWidth={1 + p * 6} strokeLinecap="round" opacity={p * 0.6} />;
        })}
      </svg>
    );
  if (k === 'work') {
    const g = 64;
    return (
      <svg width={w} height={h} style={{ position: 'absolute' }}>
        {Array.from({ length: Math.ceil(w / g) * Math.ceil(h / g) }, (_, i) => {
          const x = (i % Math.ceil(w / g)) * g + g / 2;
          const y = Math.floor(i / Math.ceil(w / g)) * g + g / 2;
          const v = 0.5 + 0.5 * Math.sin(Math.hypot(x - cx, y - cy) / 95 - (t - at) * 7);
          return <circle key={i} cx={x} cy={y} r={2 + v * 5.5} fill="#ccfbf1" opacity={0.1 + v * 0.34} />;
        })}
      </svg>
    );
  }
  return (
    <svg width={w} height={h} style={{ position: 'absolute' }}>
      {Array.from({ length: 5 }, (_, i) => {
        const age = t - at - i * BEAT;
        const p = age < 0 ? 0 : Math.min(1, age / 1.2);
        return <circle key={i} cx={cx} cy={cy} r={200 + OUT(p) * R * 0.8} fill="none" stroke={i % 2 ? C.gold : '#ffedd5'} strokeWidth={mix(46, 2, p)} opacity={age < 0 ? 0 : (1 - p) * 0.7} />;
      })}
      <circle cx={cx} cy={cy} r={330 + 60 * beat(t, at)} fill={hot} opacity={0.25} />
    </svg>
  );
};

/** 5-sahna: Yo'lda / Ishda / Sportda — ilovadagi kartalar zarbaga tushib aylanadi. */
export const Moods: React.FC<{ t: number }> = ({ t }) => {
  const { w, h, tall } = useFmt();
  const cx = tall ? w / 2 : w * 0.25;
  const cy = tall ? h * 0.6 : h * 0.5;
  const s = tall ? 640 : 520;
  const inn = ez(t, Q.road - 0.3, Q.road + 0.25, 1, 0);
  const idx = t < Q.work ? 0 : t < Q.sport ? 1 : 2;
  const m = MOODS[idx];
  const next = MOODS[idx + 1]?.at ?? Q.lyrics;
  const flip = ez(t, next - 0.17, next, 0, 92, IN) + (idx === 0 ? 0 : ez(t, m.at, m.at + 0.55, -92, 0, BACK));
  return (
    <AbsoluteFill style={{ transform: `translateX(${inn * w}px)`, filter: inn > 0.02 ? `blur(${inn * 14}px)` : undefined }}>
      {MOODS.slice(0, idx + 1).map((o, i) => {
        const r = i === 0 ? 150 : ez(t, o.at - 0.06, o.at + 0.42, 0, 150, IO);
        return (
          <AbsoluteFill key={o.k} style={{ background: `radial-gradient(circle at ${cx}px ${cy}px, ${o.bg}, #09090b 85%)`, clipPath: `circle(${r}% at ${cx}px ${cy}px)` }}>
            {i >= idx - 1 && <Pattern k={o.k} t={t} at={o.at} hot={o.hot} cx={cx} cy={cy} />}
          </AbsoluteFill>
        );
      })}
      <Glow x={cx} y={cy} r={s * 1.1} c="rgba(0,0,0,.55)" />
      <div style={{ position: 'absolute', left: cx, top: cy, perspective: 1500 }}>
        <div style={{ width: s, height: s * 1.06, marginLeft: -s / 2, marginTop: -s * 0.53, borderRadius: s * 0.16, background: `linear-gradient(150deg, ${m.g})`, transform: `rotateX(6deg) rotateY(${flip + 9 * Math.sin(t * 1.4)}deg) scale(${1 + 0.035 * beat(t, Q.road)})`, boxShadow: 'inset 0 3px 2px rgba(255,255,255,.4), inset 0 0 0 2px rgba(255,255,255,.14), 0 60px 110px rgba(0,0,0,.5)', position: 'relative' }}>
          <div style={{ position: 'absolute', left: s * 0.09, top: s * 0.09, width: s * 0.32, height: s * 0.32, borderRadius: s * 0.09, background: 'rgba(0,0,0,.32)', display: 'grid', placeItems: 'center' }}>
            <svg viewBox="0 0 24 24" width={s * 0.18} fill="none" stroke="#fff" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
              {ICONS[m.k]}
            </svg>
          </div>
          <T size={s * 0.13} weight={600} style={{ position: 'absolute', left: s * 0.09, bottom: s * 0.09, letterSpacing: -s * 0.002 }}>
            {m.label}
          </T>
        </div>
      </div>
      {MOODS.map((o, i) => (
        <div key={o.k} style={{ position: 'absolute', left: tall ? 0 : w * 0.45, width: tall ? w : undefined, top: tall ? h * 0.145 : h * 0.5 - 145, display: 'flex', justifyContent: 'center' }}>
          <Rise t={t} at={o.at - (i ? 0.02 : 0.1)} out={(MOODS[i + 1]?.at ?? Q.lyrics) - 0.24} text={o.word} size={tall ? 250 : 238} step={0.018} dur={0.42} />
        </div>
      ))}
    </AbsoluteFill>
  );
};

const LINES = [
  ['Derazamni chertar', 'yomgʻir'],
  ['Esimga tushar', 'sening koʻzing'],
  ['Har bir tomchi —', 'bir xotira'],
];
/** 6-sahna: so'zlar telefondan chiqib kadrni egallaydi, yomg'ir yog'adi. */
export const Lyrics: React.FC<{ t: number }> = ({ t }) => {
  const { w, h, tall } = useFmt();
  const size = tall ? 112 : 110;
  const gap = size * 0.55;
  const block = size * 1.02 * 2 + gap;
  const at = Q.lyrics;
  const active = ez(t, at + 0.55, at + 1.05, 0, 1, IO);
  const out = ez(t, Q.genres - 0.46, Q.genres - 0.12, 0, 1, IN);
  const enter = ez(t, at - 0.02, at + 0.85, 0, 1);
  const px = tall ? w * 0.5 : w * 0.25;
  const py = tall ? mix(h * 0.6, h * 0.84, enter) : h * 0.55;
  const words = LINES[1].join(' ').split(' ');
  const sweep = (t - (at + 0.85)) / 0.42;
  return (
    <AbsoluteFill style={{ background: C.bg, opacity: ez(t, at - 0.12, at + 0.06, 0, 1) }}>
      <Glow x={px} y={tall ? h * 0.78 : h * 0.5} r={h * (tall ? 0.45 : 0.9)} c="#4d6b2f" o={0.8} />
      <svg width={w} height={h} style={{ position: 'absolute' }}>
        {Array.from({ length: 80 }, (_, i) => {
          const sp = 0.7 + rnd(i) * 0.8;
          const y = ((rnd(i + 40) + t * sp) % 1) * (h + 200) - 100;
          const x = rnd(i + 80) * w * 1.1 - y * 0.08;
          return <line key={i} x1={x} y1={y} x2={x - 5} y2={y + 46 * sp + 14} stroke="#d9f99d" strokeWidth={1 + sp} opacity={0.08 + 0.14 * rnd(i + 9)} strokeLinecap="round" />;
        })}
      </svg>
      <div style={{ position: 'absolute', left: px, top: py - out * h * 0.25, perspective: 2200, opacity: 1 - out }}>
        <div style={{ transform: 'translate(-50%,-50%)', transformStyle: 'preserve-3d' }}>
          <Phone src="lyrics" w={tall ? 600 : 440} rx={tall ? mix(4, 22, enter) : 6} ry={mix(-88, tall ? 0 : 24, enter) - (t - at) * 1.6} rz={tall ? 0 : -4} glow="rgba(132,163,80,.35)" />
        </div>
      </div>
      <div style={{ position: 'absolute', perspective: 1800, left: tall ? 72 : w * 0.45, top: tall ? h * 0.1 : h * 0.5 - block * 1.5 + gap / 2 }}>
        <div style={{ transformOrigin: '0 50%', transform: `rotateY(${tall ? 0 : mix(-22, -11, enter)}deg) translateY(${(tall ? 0.15 : 1) * block - active * (tall ? 0.15 : 1) * block + mix(130, 0, enter) - out * h * 0.5}px)` }}>
          {LINES.map((l, i) => {
            const on = i === 1 ? active : i === 0 ? 1 - active : 0;
            let n = -1;
            return (
              <div key={i} style={{ marginBottom: gap, opacity: ez(t, at + 0.1 + i * 0.09, at + 0.6 + i * 0.09, 0, 1) * mix(0.22, 1, on) * (1 - out), filter: on < 0.98 ? `blur(${(1 - on) * 3}px)` : undefined, fontFamily: FONT, fontWeight: 800, fontSize: size, lineHeight: 1.02, letterSpacing: -size * 0.034, color: C.text, whiteSpace: 'nowrap', textShadow: `0 0 80px rgba(163,190,90,${0.5 * on})` }}>
                {l.map((row) => (
                  <div key={row}>
                    {row.split(' ').map((wd, j) => {
                      n++;
                      const k = i === 1 ? Math.max(0, Math.min(1, sweep - n)) : 0;
                      return (
                        <span key={j} style={{ position: 'relative', display: 'inline-block', marginRight: '.24em' }}>
                          {wd}
                          <span style={{ position: 'absolute', left: 0, top: 0, color: C.gold, clipPath: `inset(-20% ${100 - k * 104}% -20% -4%)` }}>{i === 1 ? words[n] : ''}</span>
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const GENRES: [string, string, string][] = [
  ['Milliy pop', '#eab308', '#c2410c'],
  ['Maqom', '#10b981', '#0d9488'],
  ['Hip-hop', '#475569', '#1e293b'],
  ['Raqsbop', '#ec4899', '#f43f5e'],
  ['Retro xitlar', '#3b82f6', '#4f46e5'],
  ['Toʻybop', '#ef4444', '#ea580c'],
  ['Sokin taronalar', '#14b8a6', '#06b6d4'],
  ['Estrada', '#f59e0b', '#d97706'],
];
const COLS = 7;
const ROWS = 9;
const FC = 3;
const FR = 4;
/** 7-sahna: Milliy pop → Maqom → butun devor → hammasi bitta telefonga yig'iladi. */
export const Genres: React.FC<{ t: number }> = ({ t }) => {
  const { w, h, tall } = useFmt();
  const cw = tall ? 430 : 480;
  const ch = cw * 0.54;
  const G = 30;
  const at = Q.genres;
  const near = tall ? 2.05 : 2.5;
  const pull = ez(t, Q.phone - 0.3, Q.phone + 0.9, 0, 1, IO);
  const Z = mix(ez(t, at - 0.1, at + 0.5, near * 1.7, near), tall ? 0.98 : 0.92, pull) * (1 + (t - at) * 0.012);
  const pan = ez(t, at + 0.62, at + 1.05, 0, 1, IO);
  const fx = (mix(pan, 0.5, pull) * (cw + G)) / 1;
  const col = ez(t, Q.collapse, Q.collapse + 0.85, 0, 1, IN);
  const rise = ez(t, Q.phone, Q.phone + 0.95, 0, 1);
  const gone = ez(t, Q.end - 0.22, Q.end + 0.12, 0, 1, IN);
  const cy = h * (tall ? 0.52 : 0.54);
  const pw = tall ? 600 : 420;
  return (
    <AbsoluteFill style={{ background: C.bg, opacity: ez(t, at - 0.14, at + 0.02, 0, 1) }}>
      <Glow x={w / 2} y={h / 2} r={w * 0.7} ry={h * 0.7} c="#78350f" o={0.45} />
      <div style={{ position: 'absolute', left: w / 2, top: mix(h / 2, cy, pull), perspective: 1700 }}>
        <div style={{ transformStyle: 'preserve-3d', transform: `rotateX(${mix(4, tall ? 18 : 26, pull)}deg) rotateZ(${mix(-3, tall ? -10 : -14, pull)}deg) scale(${Z})` }}>
          {Array.from({ length: COLS * ROWS }, (_, i) => {
            const c = (i % COLS) - FC;
            const r = Math.floor(i / COLS) - FR;
            const [n, a, b] = GENRES[(c + r * 3 + 80) % 8];
            const hero = r === 0 && (c === 0 || c === 1);
            const drift = (c % 2 ? -1 : 1) * pull * (24 + (t - Q.phone) * 26);
            const show = hero ? 1 : ez(t, Q.phone - 0.35 + Math.hypot(c, r) * 0.05, Q.phone + 0.25 + Math.hypot(c, r) * 0.05, 0, 1);
            if (show <= 0 || col >= 1) return null;
            const x = (c * (cw + G) - fx) * (1 - col);
            const y = (r * (ch + G) + drift) * (1 - col);
            const s = (0.7 + 0.3 * show) * (1 - col * 0.92);
            return (
              <div
                key={i}
                style={{ position: 'absolute', left: -cw / 2, top: -ch / 2, width: cw, height: ch, borderRadius: 38, opacity: show * (1 - 0.45 * pull) * (col > 0.85 ? (1 - col) / 0.15 : 1), background: `linear-gradient(135deg,${a},${b})`, boxShadow: 'inset 0 2px 1px rgba(255,255,255,.35), 0 30px 50px rgba(0,0,0,.4)', transform: `translate(${x}px,${y}px) scale(${s}) rotate(${col * 70 * (c % 2 ? 1 : -1)}deg)` }}
              >
                <T size={56} style={{ position: 'absolute', left: 36, top: 30, letterSpacing: -1.2, whiteSpace: 'nowrap' }}>
                  {n}
                </T>
                <svg viewBox="0 0 24 24" width={ch * 0.42} fill="none" stroke="#fff" strokeOpacity=".28" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ position: 'absolute', right: 26, bottom: 18 }}>
                  <path d="M9 18V5l12-2v13" />
                  <circle cx="6" cy="18" r="3" />
                  <circle cx="18" cy="16" r="3" />
                </svg>
              </div>
            );
          })}
        </div>
      </div>
      <AbsoluteFill style={{ opacity: rise, background: `radial-gradient(ellipse ${tall ? '62% 46%' : '32% 70%'} at 50% 50%, rgba(9,9,11,.85), rgba(9,9,11,.12) 75%, rgba(9,9,11,.3))` }} />
      {rise > 0 && gone < 1 && (
        <div style={{ position: 'absolute', left: w / 2, top: cy + (1 - rise) * h * 0.85, perspective: 2200, opacity: gone > 0.8 ? (1 - gone) / 0.2 : 1 }}>
          <div style={{ transform: `translate(-50%,-50%) scale(${(1 + 0.045 * Math.sin(Math.min(1, col) * Math.PI)) * mix(1, 0.05, gone)})`, transformStyle: 'preserve-3d' }}>
            <Phone src="search" w={pw} rx={mix(30, 6, rise)} ry={mix(-30, tall ? 9 : 13, rise) + (t - Q.phone - 0.5) * 2 - gone * 120} rz={-2} />
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};
