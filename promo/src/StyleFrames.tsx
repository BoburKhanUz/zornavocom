import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { C, Fonts, Glow, Lens, Phone, Play, Silk, T, useFmt } from './kit';

const Bg: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ background: C.bg, overflow: 'hidden' }}>{children}</AbsoluteFill>
);
const Center: React.FC<{ children: React.ReactNode; x: number; y: number; p?: number }> = ({ children, x, y, p = 2200 }) => (
  <div style={{ position: 'absolute', left: x, top: y, transform: 'translate(-50%,-50%)', perspective: p }}>{children}</div>
);

/** 1–2: tong va oqshom. Play ufqdan quyosh kabi chiqadi, keyin oy kabi osilib turadi. */
const Dawn: React.FC<{ night?: boolean }> = ({ night }) => {
  const { w, h, tall } = useFmt();
  const a = night ? '#3b5bdb' : '#f59e0b';
  const b = night ? '#6d28d9' : '#ea580c';
  const px = tall ? w * 0.5 : w * 0.76;
  const py = night ? h * (tall ? 0.27 : 0.32) : h * (tall ? 0.63 : 0.6);
  const hz = tall ? h * 0.72 : h * 0.79;
  return (
    <Bg>
      <Glow x={px} y={hz} r={w * (tall ? 1.1 : 0.62)} ry={h * 0.5} c={b} o={night ? 0.38 : 0.55} />
      <Glow x={px} y={py} r={h * (tall ? 0.3 : 0.52)} c={a} o={night ? 0.42 : 0.75} />
      <Center x={px} y={py}>
        <Play size={tall ? 380 : 340} id={`d${night}`} />
      </Center>
      <div style={{ position: 'absolute', left: 0, right: 0, top: hz, bottom: 0, background: `linear-gradient(${night ? '#0b1030' : '#1c0d04'}, ${C.bg} 70%)` }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: hz - 1.5, height: 3, background: `radial-gradient(closest-side at ${(px / w) * 100}% 50%, #fff, ${a} 40%, transparent)` }} />
      <Glow x={px} y={hz + 6} r={w * (tall ? 0.5 : 0.3)} ry={90} c={a} o={0.55} />
      <T size={tall ? 184 : 200} style={{ position: 'absolute', left: tall ? 72 : 120, top: tall ? (night ? h * 0.44 : h * 0.16) : h * 0.29 }}>
        {night ? 'Kechqurun' : 'Ertalab'}
      </T>
      <T
        size={tall ? 74 : 72}
        weight={600}
        style={{ position: 'absolute', left: tall ? 80 : 128, top: tall ? (night ? h * 0.44 : h * 0.16) + 214 : h * 0.29 + 226, color: night ? '#a5b4fc' : '#fcd34d' }}
      >
        {night ? 'butunlay boshqa.' : 'bir kayfiyat.'}
      </T>
      <Lens />
    </Bg>
  );
};

/** 3: bosish lahzasi — ilovadagi "Tinglash" tugmasi butun kadrda. */
const Tap: React.FC = () => {
  const { w, h, tall } = useFmt();
  const s = tall ? 2.12 : 2.6;
  return (
    <Bg>
      <Glow x={w / 2} y={h / 2} r={w * (tall ? 1 : 0.6)} ry={h * (tall ? 0.42 : 0.75)} c="#b45309" o={0.6} />
      {[1, 1.55, 2.25, 3.1].map((k, i) => (
        <div
          key={k}
          style={{ position: 'absolute', left: w / 2, top: h / 2, width: 440 * s * 0.92 * (tall ? 0.9 : 0.8) + 260 * k, height: 170 * s + 260 * k, transform: 'translate(-50%,-50%)', borderRadius: 9999, border: `${5 - i}px solid rgba(250,204,21,${0.6 - i * 0.14})` }}
        />
      ))}
      <Glow x={w / 2} y={h / 2} r={330 * s} ry={210 * s} c="rgba(250,204,21,.6)" />
      <Center x={w / 2} y={h / 2} p={1600}>
        <div style={{ transform: 'rotateX(14deg) rotateY(-10deg)', display: 'flex', alignItems: 'center', gap: 34 * s * 0.8, padding: 16 * s, paddingRight: 60 * s * 0.8, borderRadius: 999, background: 'linear-gradient(170deg,#fde047,#facc15 45%,#f0a90c)', boxShadow: `inset 0 ${3 * s}px ${4 * s}px rgba(255,255,255,.65)` }}>
          <div style={{ width: 118 * s, height: 118 * s, borderRadius: 999, background: C.bg, display: 'grid', placeItems: 'center' }}>
            <div style={{ transform: `translateX(${5 * s}px)` }}>
              <Play size={56 * s} id="tap" />
            </div>
          </div>
          <T size={56 * s} style={{ color: C.bg }}>
            Tinglash
          </T>
        </div>
      </Center>
      <Lens />
    </Bg>
  );
};

/** 4: Mening to'lqinim — oqim telefondan chiqib, uning orqasi va oldidan o'tadi. */
const Wave: React.FC = () => {
  const { w, h, tall } = useFmt();
  const x = tall ? w * 0.5 : w * 0.7;
  const y = tall ? h * 0.63 : h * 0.53;
  return (
    <Bg>
      <Glow x={x} y={y} r={h * (tall ? 0.42 : 0.8)} c="#b45309" o={0.55} />
      <div style={{ position: 'absolute', left: -w * 0.1, top: y - h * 0.5, transform: 'rotate(-8deg)' }}>
        <Silk id="s1" w={w * 1.2} h={h} t={1.2} amp={tall ? 190 : 230} spread={tall ? 300 : 330} n={64} sw={3} />
      </div>
      <Center x={x} y={y}>
        <Phone src="home" w={tall ? 560 : 430} rx={8} ry={tall ? -16 : -24} rz={tall ? 4 : 5} />
      </Center>
      <div style={{ position: 'absolute', left: -w * 0.1, top: y - h * 0.5 + h * (tall ? 0.17 : 0.3), transform: 'rotate(-8deg)' }}>
        <Silk id="s2" w={w * 1.2} h={h} t={3.4} amp={tall ? 90 : 90} spread={70} n={18} sw={3.4} blur={1.2} o={0.9} />
      </div>
      <T size={tall ? 150 : 158} style={{ position: 'absolute', left: tall ? 0 : 120, width: tall ? w : undefined, textAlign: tall ? 'center' : 'left', top: tall ? h * 0.1 : h * 0.33, textShadow: '0 8px 60px rgba(0,0,0,.7)' }}>
        Mening
        <br />
        <span style={{ color: C.gold }}>toʻlqinim</span>
      </T>
      <Lens />
    </Bg>
  );
};

/** 5: qo'shiq so'zlari telefondan chiqib, kadrni egallaydi. */
const Lyrics: React.FC = () => {
  const { w, h, tall } = useFmt();
  const L = ['Derazamni chertar yomgʻir', 'Esimga tushar sening koʻzing', 'Har bir tomchi — bir xotira'];
  const st = (i: number): React.CSSProperties => ({
    color: i === 1 ? C.text : 'rgba(250,250,250,.2)',
    filter: i === 1 ? undefined : 'blur(3px)',
    marginBottom: tall ? 54 : 52,
    textShadow: i === 1 ? '0 0 80px rgba(163,190,90,.55)' : undefined,
  });
  return (
    <Bg>
      <Glow x={tall ? w * 0.5 : w * 0.24} y={tall ? h * 0.78 : h * 0.5} r={h * (tall ? 0.45 : 0.9)} c="#4d6b2f" o={0.75} />
      <Center x={tall ? w * 0.5 : w * 0.215} y={tall ? h * 0.83 : h * 0.55}>
        <Phone src="lyrics" w={tall ? 600 : 430} rx={tall ? 24 : 6} ry={tall ? 0 : 26} rz={tall ? 0 : -4} glow="rgba(132,163,80,.35)" />
      </Center>
      <div style={{ position: 'absolute', perspective: 1800, left: tall ? 72 : w * 0.41, top: tall ? h * 0.11 : h * 0.2, width: tall ? w - 130 : w * 0.56 }}>
        <div style={{ transform: tall ? undefined : 'rotateY(-13deg)', transformOrigin: '0 50%' }}>
          {L.map((t, i) => (
            <T key={t} size={tall ? 112 : 108} style={st(i)}>
              {i === 1 ? (
                <>
                  Esimga tushar <span style={{ color: C.gold }}>sening</span> koʻzing
                </>
              ) : (
                t
              )}
            </T>
          ))}
        </div>
      </div>
      <Lens />
    </Bg>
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
/** 6: janrlar devori — bitta telefonga yig'iladi. */
const Genres: React.FC = () => {
  const { w, h, tall } = useFmt();
  const cols = tall ? 3 : 5;
  const rows = tall ? 8 : 5;
  const cw = tall ? 430 : 480;
  const ch = cw * 0.54;
  return (
    <Bg>
      <div style={{ position: 'absolute', inset: 0, perspective: 1700 }}>
        <div style={{ position: 'absolute', left: '50%', top: '50%', display: 'flex', gap: 30, transform: `translate(-50%,-50%) rotateX(${tall ? 18 : 26}deg) rotateZ(${tall ? -10 : -14}deg) translateZ(-120px)` }}>
          {Array.from({ length: cols }, (_, c) => (
            <div key={c} style={{ display: 'flex', flexDirection: 'column', gap: 30, transform: `translateY(${c % 2 ? -110 : 40}px)` }}>
              {Array.from({ length: rows }, (_, r) => {
                const [n, a, b] = GENRES[(c * 3 + r * (tall ? 1 : 2) + (tall ? 0 : r > 3 ? 1 : 0)) % GENRES.length];
                return (
                  <div key={r} style={{ width: cw, height: ch, borderRadius: 38, padding: '30px 36px', boxSizing: 'border-box', background: `linear-gradient(135deg,${a},${b})`, boxShadow: '0 40px 70px rgba(0,0,0,.5), inset 0 2px 1px rgba(255,255,255,.35)' }}>
                    <T size={54} style={{ letterSpacing: -1.2 }}>{n}</T>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse ${tall ? '62% 46%' : '34% 72%'} at 50% 50%, rgba(9,9,11,.9), rgba(9,9,11,.3) 70%, rgba(9,9,11,.5))` }} />
      <Center x={w / 2} y={tall ? h * 0.52 : h * 0.54}>
        <Phone src="search" w={tall ? 600 : 420} rx={6} ry={tall ? 10 : 14} rz={-2} />
      </Center>
      <Lens />
    </Bg>
  );
};

/** 7: yakun — Play logodagi joyida. */
const End: React.FC = () => {
  const { w, h, tall } = useFmt();
  const m = tall ? 430 : 330;
  return (
    <Bg>
      <Glow x={w / 2} y={h * 0.42} r={h * (tall ? 0.34 : 0.62)} c="#a16207" o={0.6} />
      <div style={{ position: 'absolute', left: -w * 0.1, top: h * (tall ? 0.2 : 0.02) }}>
        <Silk id="s3" w={w * 1.2} h={h * (tall ? 0.45 : 0.8)} t={5.1} amp={tall ? 120 : 130} spread={260} n={40} sw={1.6} o={0.28} blur={2} />
      </div>
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Img src={staticFile('brand/mark.svg')} style={{ width: m, height: m, filter: 'drop-shadow(0 30px 60px rgba(0,0,0,.6))' }} />
        <Img src={staticFile('brand/wordmark.svg')} style={{ width: tall ? 700 : 620, marginTop: tall ? 64 : 44 }} />
        <T size={tall ? 78 : 66} weight={600} style={{ marginTop: tall ? 72 : 48, color: C.gold, letterSpacing: -1.4 }}>
          Izlaganingiz — shu yerda
        </T>
        <T size={44} weight={500} style={{ marginTop: tall ? 44 : 30, color: C.dim, letterSpacing: 0 }}>
          zornavo.com
        </T>
      </AbsoluteFill>
      <Lens />
    </Bg>
  );
};

const LIST = [() => <Dawn />, () => <Dawn night />, Tap, Wave, Lyrics, Genres, End];
export const STYLE_COUNT = LIST.length;
export const StyleFrames: React.FC = () => {
  const S = LIST[useCurrentFrame()] ?? End;
  return (
    <>
      <Fonts />
      <S />
    </>
  );
};
