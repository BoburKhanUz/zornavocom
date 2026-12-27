import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AbsoluteFill, Audio, cancelRender, continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { beat, ez, IN, IO, mix, OUT } from '../anim';
import { C, FONT, Fonts, Play, useFmt } from '../kit';
import { Q } from './cues';
import { loadAssets, Stage } from './stage';

/** So'zma-so'z: xiralikdan aniqlikka, harf oralig'i yig'iladi, ustidan oltin yorug'lik o'tadi. */
const Say: React.FC<{ t: number; at: number; out: number; text: string; size: number; weight?: number; step?: number; color?: string; shine?: boolean; style?: React.CSSProperties }> = ({ t, at, out, text, size, weight = 600, step = 0.11, color = C.text, shine, style }) => {
  // Ko'rinmasa ham joyini egallab turadi: keyingi so'z kelganda qator sakramaydi
  const off = t < at || t > out + 0.4;
  const o = ez(t, out, out + 0.35, 0, 1, IN);
  const s = ez(t, at + 0.2, at + 1.7, 130, -40, (x) => x);
  return (
    <div style={{ fontFamily: FONT, fontWeight: weight, fontSize: size, lineHeight: 1.1, letterSpacing: -size * 0.035, whiteSpace: 'pre', display: 'flex', visibility: off ? 'hidden' : undefined, opacity: 1 - o, filter: o ? `blur(${o * 18}px)` : undefined, transform: `scale(${1 + o * 0.08})`, ...style }}>
      {text.split(' ').map((w, i, a) => {
        const k = ez(t, at + i * step, at + i * step + 0.7, 0, 1);
        const paint: React.CSSProperties = shine
          ? { backgroundImage: `linear-gradient(100deg, ${color} ${s - 22}%, #fff7d6 ${s - 6}%, ${C.gold} ${s}%, ${color} ${s + 24}%)`, WebkitBackgroundClip: 'text', color: 'transparent', textShadow: 'none' }
          : { color };
        return (
          <span key={i} style={{ display: 'inline-block', padding: '.06em .05em .16em', margin: '-.06em -.05em -.16em', opacity: k, filter: k < 0.995 ? `blur(${(1 - k) * size * 0.16}px)` : undefined, transform: `translateY(${(1 - k) * size * 0.45}px) scale(${mix(1.12, 1, k)})`, ...paint }}>
            {w}
            {i < a.length - 1 ? ' ' : ''}
          </span>
        );
      })}
    </div>
  );
};

const Box: React.FC<{ top?: number; bottom?: number; left?: number; children: React.ReactNode; align?: string; style?: React.CSSProperties }> = ({ top, bottom, left, children, align = 'center', style }) => (
  <div style={{ position: 'absolute', top, bottom, left: left ?? 0, right: left === undefined ? 0 : undefined, display: 'flex', flexDirection: 'column', alignItems: align, ...style }}>{children}</div>
);

const LINES = ['Derazamni chertar yomgʻir', 'Esimga tushar sening koʻzing', 'Har bir tomchi — bir xotira', 'Har bir tomchi — sening soʻzing', 'Derazamni chertar yomgʻir', 'Esimga tushar sening koʻzing'];
/** Qo'shiq so'zlari: aylanuvchi 3D baraban. "Jo'r bo'ling"da faol qator ko'payib, butun kadrni to'ldiradi. */
const Drum: React.FC<{ t: number }> = ({ t }) => {
  const { w, h, tall } = useFmt();
  if (t < Q.whip - 0.1 || t > Q.shelf + 0.2) return null;
  const size = tall ? 106 : 138;
  const inn = ez(t, Q.whip - 0.1, Q.whip + 0.55, 0, 1);
  const out = ez(t, Q.shelf - 0.25, Q.shelf + 0.1, 0, 1, IN);
  const sing = ez(t, Q.sing - 0.18, Q.sing + 0.12, 0, 1, IO);
  const step = 34;
  const pos = mix(-0.6, 0, inn) + ez(t, Q.line + 0.75, Q.line + 1.05, 0, 1, IO);
  const rad = tall ? 960 : 520;
  return (
    <AbsoluteFill style={{ opacity: 1 - out }}>
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 45%, rgba(9,9,11,.35), rgba(9,9,11,.75))' }} />
      <div style={{ position: 'absolute', left: w / 2, top: h * 0.46, perspective: 1500, opacity: 1 - sing, transform: `scale(${1 + sing * 0.5})` }}>
        <div style={{ transformStyle: 'preserve-3d', transform: `translateZ(${-rad}px) rotateX(${(1 - inn) * 40}deg)` }}>
          {LINES.map((l, i) => {
            const d = i - 0 - pos;
            const near = Math.max(0, 1 - Math.abs(d));
            const start = i === 0 ? Q.line - 0.05 : Q.line + 0.95;
            const words = l.split(' ');
            const rows = tall ? [words.slice(0, 2), words.slice(2)] : [words];
            let n = -1;
            return (
              <div key={i} style={{ position: 'absolute', width: 2400, left: -1200, top: -size * (tall ? 1.08 : 0.6), textAlign: 'center', transform: `rotateX(${-d * (tall ? 29 : step)}deg) translateZ(${rad}px)`, opacity: Math.abs(d) > 2.3 ? 0 : mix(0.2, 1, near) * inn, filter: near < 0.95 ? `blur(${(1 - near) * 5}px)` : undefined, fontFamily: FONT, fontWeight: 800, fontSize: size, letterSpacing: -size * 0.036, lineHeight: 1.08, whiteSpace: 'nowrap', color: C.text }}>
                {rows.map((row, ri) => (
                  <div key={ri}>
                    {row.map((wd) => {
                      n++;
                      const k = i > 1 ? 0 : Math.max(0, Math.min(1, (t - start) / 0.2 - n * 0.95));
                      const hot = i < 2 ? Math.exp(-Math.pow((t - start) / 0.2 - n * 0.95 - 0.5, 2) * 2) : 0;
                      return (
                        <span key={n} style={{ position: 'relative', display: 'inline-block', margin: '0 .12em', transform: `translateY(${-hot * 12}px) scale(${1 + hot * 0.06})` }}>
                          {wd}
                          <span style={{ position: 'absolute', left: 0, top: 0, color: C.gold, clipPath: `inset(-20% ${100 - k * 104}% -20% -4%)` }}>{wd}</span>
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
      {sing > 0 && <AbsoluteFill style={{ background: 'linear-gradient(160deg,#fde047,#facc15 45%,#f59e0b)', clipPath: `circle(${ez(t, Q.sing - 0.16, Q.sing + 0.24, 0, 120, OUT)}% at 50% 46%)` }} />}
      {sing > 0 && (
        <div style={{ position: 'absolute', left: w / 2, top: h / 2, transform: `rotate(-7deg) scale(${mix(1.25, 1, sing) + 0.03 * beat(t, Q.sing)})`, opacity: sing }}>
          {Array.from({ length: tall ? 17 : 9 }, (_, i) => {
            const r = i - (tall ? 8 : 4);
            const S = tall ? 176 : 214;
            const on = r === 0;
            const k = ez(t, Q.sing - 0.1 + Math.abs(r) * 0.045, Q.sing + 0.3 + Math.abs(r) * 0.045, 0, 1);
            const x = (r % 2 ? 1 : -1) * (t - Q.sing) * (on ? 0 : 150) + (r % 2 ? -170 : 170) * (on ? 0 : 1);
            return (
              <div key={i} style={{ position: 'absolute', left: -2200, width: 4400, top: r * S * 0.98 - S * 0.56, textAlign: 'center', whiteSpace: 'nowrap', fontFamily: FONT, fontWeight: 800, fontSize: S, lineHeight: 1.12, letterSpacing: -S * 0.04, opacity: k * (on ? 1 : 0.62 - Math.abs(r) * (tall ? 0.05 : 0.08)), transform: `translateX(${x}px) scaleY(${mix(0.3, 1, k)})`, color: on ? C.bg : 'transparent', WebkitTextStroke: on ? undefined : `3px ${C.bg}` }}>
                {on ? 'Joʻr boʻling!' : 'Joʻr boʻling!   Joʻr boʻling!   Joʻr boʻling!'}
              </div>
            );
          })}
        </div>
      )}
    </AbsoluteFill>
  );
};

const MOOD: [string, string][] = [
  ['Yoʻlda', '#7dd3fc'],
  ['Ishda', '#5eead4'],
  ['Sportda', '#fdba74'],
];

const Copy: React.FC<{ t: number }> = ({ t }) => {
  const { w, h, tall } = useFmt();
  const big = tall ? 96 : 104;
  const L = tall ? undefined : 130;
  const al = tall ? 'center' : 'flex-start';
  const mi = Q.mood.filter((m) => t >= m).length - 1;
  const tap = ez(t, Q.tapEnd - 0.14, Q.tapEnd, 0, 1, IO) - ez(t, Q.tapEnd, Q.tapEnd + 0.4, 0, 1);
  const pill = ez(t, Q.listen, Q.listen + 0.75, 0, 1);
  const pw = tall ? 540 : 440;
  const ph = tall ? 156 : 126;
  const bottom = tall ? h * 0.138 : h * 0.075;
  const hit = t > Q.tapEnd ? ez(t, Q.tapEnd, Q.tapEnd + 1.1, 0, 1) : 0;
  const shade: React.CSSProperties = { textShadow: '0 6px 50px rgba(0,0,0,.65)' };
  return (
    <AbsoluteFill>
      {/* 1. Taqdimot */}
      <Box top={tall ? h * 0.4 : h * 0.42}>
        {tall ? (
          <>
            <Say t={t} at={Q.hello} out={Q.moment - 0.45} text="Qadrli musiqa" size={112} shine />
            <Say t={t} at={Q.hello + 0.28} out={Q.moment - 0.42} text="ixlosmandlari!" size={112} shine />
          </>
        ) : (
          <Say t={t} at={Q.hello} out={Q.moment - 0.45} text="Qadrli musiqa ixlosmandlari!" size={118} shine step={0.2} />
        )}
      </Box>
      <Box top={tall ? h * 0.4 : h * 0.42}>
        {tall ? (
          <>
            <Say t={t} at={Q.moment} out={Q.present - 0.5} text="Siz uzoq kutgan" size={112} shine step={0.2} />
            <Say t={t} at={Q.moment + 0.85} out={Q.present - 0.46} text="lahza keldi!" size={112} color={C.gold} step={0.2} />
          </>
        ) : (
          <div style={{ display: 'flex', gap: 30 }}>
            <Say t={t} at={Q.moment} out={Q.present - 0.5} text="Siz uzoq kutgan" size={118} shine step={0.2} />
            <Say t={t} at={Q.moment + 0.85} out={Q.present - 0.46} text="lahza keldi!" size={118} color={C.gold} step={0.2} />
          </div>
        )}
      </Box>
      <Box top={tall ? h * 0.36 : h * 0.31} style={{ filter: 'drop-shadow(0 0 18px rgba(20,8,0,.95))' }}>
        <Say t={t} at={Q.present} out={Q.boom - 0.35} text={tall ? 'Biz sizga yangi' : 'Biz sizga yangi musiqa ilovasini'} size={tall ? 92 : 78} step={0.24} color="#e4e4e7" />
        {tall && <Say t={t} at={Q.present + 0.95} out={Q.boom - 0.33} text="musiqa ilovasini" size={92} step={0.24} color="#e4e4e7" />}
      </Box>
      <Box top={tall ? h * 0.48 : h * 0.41} style={{ filter: 'drop-shadow(0 0 34px rgba(20,8,0,.95)) drop-shadow(0 4px 10px rgba(20,8,0,.6))' }}>
        <Say t={t} at={Q.taqdim} out={Q.boom - 0.3} text={tall ? 'taqdim' : 'taqdim etamiz'} size={tall ? 232 : 236} weight={800} color="#fff" shine step={0.22} />
        {tall && <Say t={t} at={Q.taqdim + 0.25} out={Q.boom - 0.28} text="etamiz" size={232} weight={800} color="#fff" shine />}
      </Box>

      {/* 3. Hammasi bir joyda */}
      <Box top={tall ? h * 0.085 : h * 0.36} left={L} align={al} style={shade}>
        <Say t={t} at={Q.gather - 0.15} out={Q.tap - 0.45} text="Sevimli ohanglaringiz" size={tall ? 84 : 72} color="#e4e4e7" step={0.22} />
        <Say t={t} at={Q.gather + 0.85} out={Q.tap - 0.42} text="bir joyda!" size={tall ? 184 : 190} weight={800} color={C.gold} step={0.12} />
      </Box>
      {/* 4. Bitta tugma → kayfiyat */}
      <Box top={tall ? h * 0.075 : h * 0.33} left={L} align={al} style={shade}>
        <Say t={t} at={Q.press + (tall ? 0.42 : 0.12)} out={Q.whip - 0.35} text="Musiqa kayfiyatingizga" size={tall ? 80 : 66} color="#e4e4e7" step={0.14} />
        <Say t={t} at={Q.press + (tall ? 0.62 : 0.45)} out={Q.whip - 0.33} text="moslashadi" size={tall ? 172 : 162} weight={800} />
        <div style={{ position: 'relative', height: 150, marginTop: tall ? 26 : 30, display: 'flex' }}>
          {MOOD.map(([m, c], i) => {
            const k = ez(t, Q.mood[i], Q.mood[i] + 0.4, 0, 1);
            const o = ez(t, (Q.mood[i + 1] ?? Q.whip - 0.33) - 0.12, Q.mood[i + 1] ?? Q.whip - 0.33 + 0.12, 0, 1, IN);
            if (i !== mi || o >= 1) return null;
            const H = tall ? 140 : 128;
            return (
              <div key={m} style={{ height: H, borderRadius: H, padding: `0 ${H * 0.46}px 0 ${H * 0.38}px`, display: 'flex', alignItems: 'center', gap: H * 0.24, background: 'rgba(12,12,16,.55)', boxShadow: `inset 0 0 0 2.5px ${c}, 0 0 70px ${c}55`, opacity: 1 - o, transform: `translateY(${(1 - k) * 50 - o * 34}px) scale(${mix(0.8, 1, k)})`, transformOrigin: tall ? '50% 50%' : '0 50%' }}>
                <div style={{ display: 'flex', gap: H * 0.07, alignItems: 'center', height: H * 0.44 }}>
                  {[0, 1, 2, 3].map((b) => (
                    <div key={b} style={{ width: H * 0.075, borderRadius: 9, background: c, height: `${30 + 70 * Math.abs(Math.sin(t * 7.5 + b * 1.3))}%` }} />
                  ))}
                </div>
                <span style={{ fontFamily: FONT, fontWeight: 600, fontSize: H * 0.52, letterSpacing: -1.5, color: '#fff' }}>{m}</span>
              </div>
            );
          })}
        </div>
      </Box>
      <Drum t={t} />

      {/* 6. Shior */}
      <AbsoluteFill style={{ background: 'linear-gradient(transparent 52%, rgba(4,4,5,.88) 88%)', opacity: ez(t, Q.tag - 0.3, Q.tag + 0.4, 0, 1) }} />
      <Box bottom={bottom} style={shade}>
        <Say t={t} at={Q.tag} out={Q.today - 0.45} text="Siz sevgan" size={tall ? 100 : 78} color="#f4f4f5" step={0.3} />
        <Say t={t} at={Q.tag + 1.08} out={Q.today - 0.42} text={tall ? 'musiqiy' : 'musiqiy javon!'} size={tall ? 216 : 176} weight={800} color={C.gold} shine step={0.45} style={{ marginTop: -6 }} />
        {tall && <Say t={t} at={Q.tag + 1.53} out={Q.today - 0.4} text="javon!" size={216} weight={800} color={C.gold} shine style={{ marginTop: -34 }} />}
      </Box>
      {/* 7. Chaqiriq */}
      <Box bottom={tall ? h * 0.325 : h * 0.265} style={{ ...shade, opacity: 1 }}>
        <div style={{ display: 'flex', gap: tall ? 30 : 34 }}>
          <Say t={t} at={Q.today + 0.15} out={99} text="Bugundan." size={tall ? 110 : 116} weight={800} />
          <Say t={t} at={Q.today + 0.75} out={99} text="Bepul." size={tall ? 110 : 116} weight={800} color={C.gold} />
        </div>
      </Box>
      <Box bottom={tall ? h * 0.225 : h * 0.115}>
        {t > Q.listen && (
          <div style={{ position: 'relative', width: pw, height: ph, transform: `scale(${mix(0.6, 1, pill) * (1 - 0.07 * tap) * (1 + 0.02 * beat(t, Q.listen))})`, opacity: ez(t, Q.listen, Q.listen + 0.2, 0, 1) }}>
            {hit > 0 &&
              [0, 1].map((i) => {
                const p = ez(t, Q.tapEnd + i * 0.12, Q.tapEnd + 1.1 + i * 0.2, 0, 1);
                return <div key={i} style={{ position: 'absolute', left: '50%', top: '50%', width: pw + p * w * 0.7, height: ph + p * w * 0.7, transform: 'translate(-50%,-50%)', borderRadius: 9999, border: `${mix(9, 1, p)}px solid ${C.gold}`, opacity: (1 - p) * 0.75 }} />;
              })}
            <div style={{ position: 'absolute', inset: 0, borderRadius: 999, background: C.gold, boxShadow: 'inset 0 3px 3px rgba(255,255,255,.55), 0 0 90px rgba(250,204,21,.45)' }} />
            <div style={{ position: 'absolute', left: ph * 0.11, top: ph * 0.11, width: ph * 0.78, height: ph * 0.78, borderRadius: 999, background: C.bg, display: 'grid', placeItems: 'center' }}>
              <div style={{ transform: `translateX(${ph * 0.022}px) rotate(${ez(t, Q.listen, Q.listen + 0.9, -200, 0, OUT)}deg)` }}>
                <Play size={ph * 0.28} id="end-pill" />
              </div>
            </div>
            <div style={{ position: 'absolute', left: ph * 0.95, right: ph * 0.3, top: 0, bottom: 0, display: 'grid', placeItems: 'center', fontFamily: FONT, fontWeight: 800, fontSize: ph * 0.36, letterSpacing: -1.5, color: C.bg }}>Tinglash</div>
          </div>
        )}
      </Box>
      <Box bottom={tall ? h * 0.178 : h * 0.045}>
        <Say t={t} at={Q.listen + 0.5} out={99} text="zornavo.com" size={tall ? 50 : 42} weight={500} color="#d4d4d8" style={{ letterSpacing: 0 }} />
      </Box>
      <AbsoluteFill style={{ background: '#000', opacity: ez(t, Q.end - 0.55, Q.end - 0.05, 0, 1, IO) }} />
    </AbsoluteFill>
  );
};

export const Premiere: React.FC<{ music: boolean }> = ({ music }) => {
  const { fps, width, height } = useVideoConfig();
  const t = useCurrentFrame() / fps;
  const ref = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [wait] = useState(() => delayRender('3D sahna yuklanmoqda', { timeoutInMilliseconds: 200000 }));
  useEffect(() => {
    loadAssets()
      .then((a) => setStage(new Stage(ref.current!, width, height, a)))
      .catch(cancelRender);
  }, [width, height]);
  useLayoutEffect(() => {
    if (!stage) return;
    stage.render(t);
    continueRender(wait);
  }, [stage, t, wait]);
  return (
    <AbsoluteFill style={{ background: '#040405', overflow: 'hidden' }}>
      <Fonts />
      <canvas ref={ref} width={width} height={height} style={{ position: 'absolute', inset: 0, width, height }} />
      <Copy t={t} />
      <AbsoluteFill style={{ opacity: 0.06, mixBlendMode: 'overlay', backgroundImage: `url(${staticFile('brand/grain.png')})`, backgroundPosition: `${(Math.round(t * fps) * 173) % 512}px ${(Math.round(t * fps) * 291) % 512}px` }} />
      <Audio src={staticFile(`audio/premiere-${music ? 'mix' : 'mix-nomusic'}.wav`)} />
    </AbsoluteFill>
  );
};
