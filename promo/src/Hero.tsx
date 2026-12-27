import React from 'react';
import { AbsoluteFill } from 'remotion';
import tl from '../storyboard/timeline.json';
import { beat, BEAT, ez, IN, IO, mix, OUT, Rise, rnd } from './anim';
import { C, FONT, Glow, Phone, Play, Silk, T, useFmt } from './kit';

const Q = tl.cues;
const ASK = 'Musiqangiz-chi';

/** Savol belgisining nuqtasi (oltin Play aylangan joy) — shrift o'lchamlaridan hisoblanadi. */
const useAsk = () => {
  const { w, h, tall } = useFmt();
  const size = tall ? 128 : 208;
  const width = 7.97 * size * (1 - 0.034 * 1.75);
  const right = w / 2 + width / 2;
  const base = h * (tall ? 0.45 : 0.55);
  return { size, right, base, x: right - (0.585 - 0.28) * size, y: base - 0.083 * size, d: 0.186 * size };
};

/** 1–2-sahna: tong → oqshom → savol. */
export const Dawn: React.FC<{ t: number }> = ({ t }) => {
  const { w, h, tall } = useFmt();
  const ask = useAsk();
  const n = ez(t, Q.night - 0.35, Q.night + 0.75, 0, 1, IO);
  const off = ez(t, Q.ask - 0.25, Q.ask + 0.35, 1, 0, IO);
  const hz = tall ? h * 0.72 : h * 0.79;
  const S = tall ? 380 : 340;
  const px = tall ? w * 0.5 : w * 0.76;
  const rise = ez(t, 0, 2.3, 0, 1, OUT);
  const day = mix(hz + S * 0.42, tall ? h * 0.63 : h * 0.6, rise);
  const moon = tall ? h * 0.26 : h * 0.31;
  // Kechga o'tganda yoy bo'ylab ko'tariladi, savolda esa "?" nuqtasiga uchadi.
  const k = ez(t, Q.ask - 0.05, Q.ask + 0.75, 0, 1, IO);
  const x = mix(px + Math.sin(n * Math.PI) * (tall ? 90 : 120), ask.x, k);
  const y = mix(mix(day, moon, n), ask.y, k) - Math.sin(k * Math.PI) * 90;
  // Savolda nuqta musiqa zarbida uradi va tugma chiqishi bilan nuri so'nadi.
  const size = mix(S, ask.d, k) * (1 + 0.45 * k * beat(t, Q.press - 5 * BEAT));
  const bob = Math.sin(t * 1.3) * 7 * (1 - k);
  const askOut = ez(t, Q.button - 0.2, Q.button + 0.15, 0, 1, IN);
  const push = 1 + ez(t, 0, Q.ask, 0, 0.05, (v) => v);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ opacity: off, transform: `scale(${push})`, transformOrigin: `${(px / w) * 100}% ${(hz / h) * 100}%` }}>
        <AbsoluteFill style={{ opacity: 1 - n }}>
          <Glow x={px} y={hz} r={w * (tall ? 1.1 : 0.62)} ry={h * 0.5} c="#ea580c" o={0.2 + 0.4 * rise} />
          <Glow x={px} y={day} r={h * (tall ? 0.3 : 0.52)} c="#f59e0b" o={0.35 + 0.4 * rise} />
        </AbsoluteFill>
        <AbsoluteFill style={{ opacity: n }}>
          <Glow x={px} y={hz} r={w * (tall ? 1.1 : 0.62)} ry={h * 0.5} c="#6d28d9" o={0.4} />
          <Glow x={px} y={moon} r={h * (tall ? 0.3 : 0.52)} c="#3b5bdb" o={0.45} />
          {Array.from({ length: 70 }, (_, i) => {
            const s = 1.5 + rnd(i) * 3;
            return (
              <div
                key={i}
                style={{ position: 'absolute', left: rnd(i + 90) * w, top: rnd(i + 200) * hz * 0.92, width: s, height: s, borderRadius: 9, background: '#c7d2fe', opacity: 0.25 + 0.5 * Math.abs(Math.sin(t * 1.6 + i)) }}
              />
            );
          })}
        </AbsoluteFill>
      </AbsoluteFill>
      {/* Play ufq ortidan chiqadi: yer uni to'sib turadi */}
      <AbsoluteFill style={{ clipPath: t < Q.night - 0.3 ? `inset(0 0 ${h - hz}px 0)` : undefined }}>
        <Glow x={x} y={y + bob} r={size * mix(0.95, 2.2, k)} c="#fde68a" o={0.5 * (1 - askOut)} />
        <div style={{ position: 'absolute', left: x - size / 2, top: y - size / 2 + bob, transform: `rotate(${ez(t, Q.night - 0.35, Q.night + 0.8, 0, -8, IO) * (1 - k)}deg)`, opacity: t < Q.button ? 1 : 0 }}>
          <Play size={size} id="sun" dot={k} />
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ opacity: off }}>
        <div style={{ position: 'absolute', left: 0, right: 0, top: hz, bottom: 0, background: `linear-gradient(#1c0d04, ${C.bg} 70%)` }} />
        <div style={{ position: 'absolute', left: 0, right: 0, top: hz, bottom: 0, opacity: n, background: `linear-gradient(#0b1030, ${C.bg} 70%)` }} />
        {[1 - n, n].map((o, i) => (
          <div key={i} style={{ opacity: o }}>
            <div style={{ position: 'absolute', left: 0, right: 0, top: hz - 1.5, height: 3, background: `radial-gradient(closest-side at ${(px / w) * 100}% 50%, #fff, ${i ? '#3b5bdb' : '#f59e0b'} 40%, transparent)` }} />
            <Glow x={px} y={hz + 6} r={w * (tall ? 0.5 : 0.3) * (0.6 + 0.4 * rise)} ry={90} c={i ? '#3b5bdb' : '#f59e0b'} o={0.55} />
          </div>
        ))}
      </AbsoluteFill>
      <div style={{ position: 'absolute', left: tall ? 72 : 120, top: tall ? h * 0.15 : h * 0.27 }}>
        <Rise t={t} at={1.4} out={Q.night - 0.25} text="Ertalab" size={tall ? 184 : 200} />
      </div>
      <div style={{ position: 'absolute', left: tall ? 80 : 130, top: (tall ? h * 0.15 : h * 0.27) + (tall ? 212 : 228) }}>
        <Rise t={t} at={1.95} out={Q.night - 0.18} text="bir kayfiyat." size={tall ? 74 : 72} weight={600} color="#fcd34d" step={0.018} />
      </div>
      <div style={{ position: 'absolute', left: tall ? 72 : 120, top: tall ? h * 0.42 : h * 0.27 }}>
        <Rise t={t} at={Q.night + 0.2} out={Q.ask - 0.35} text="Kechqurun" size={tall ? 184 : 200} />
      </div>
      <div style={{ position: 'absolute', left: tall ? 80 : 130, top: (tall ? h * 0.42 : h * 0.27) + (tall ? 212 : 228) }}>
        <Rise t={t} at={Q.night + 0.75} out={Q.ask - 0.28} text="butunlay boshqa." size={tall ? 74 : 72} weight={600} color="#a5b4fc" step={0.018} />
      </div>
      {t > Q.ask && (
        <div
          style={{ position: 'absolute', right: w - ask.right, top: ask.base - 0.8636 * ask.size, lineHeight: 1, fontSize: ask.size, fontFamily: FONT, fontWeight: 800, letterSpacing: -ask.size * 0.034, color: C.text, whiteSpace: 'nowrap', opacity: 1 - askOut, filter: askOut ? `blur(${askOut * 14}px)` : undefined, transform: `scale(${1 + askOut * 0.12})`, transformOrigin: `calc(100% - ${ask.right - ask.x}px) ${0.78 * ask.size}px`, display: 'flex' }}
        >
          {Array.from(ASK).map((c, i) => (
            <span key={i} style={{ opacity: ez(t, Q.ask + 0.18 + i * 0.03, Q.ask + 0.5 + i * 0.03, 0, 1), transform: `translateY(${ez(t, Q.ask + 0.18 + i * 0.03, Q.ask + 0.8 + i * 0.03, 60, 0)}px)` }}>
              {c}
            </span>
          ))}
          <span style={{ letterSpacing: 0, opacity: ez(t, Q.ask + 0.62, Q.ask + 0.9, 0, 1), clipPath: 'inset(-20% -20% 32% -20%)' }}>?</span>
        </div>
      )}
    </AbsoluteFill>
  );
};

/** Ilovadagi "Tinglash" tugmasi: 192.7×72 birlik, u — bir birlikning pikseli. Ekrandagi haqiqiy tugma o'lchamlari. */
const Pill: React.FC<{ u: number; t: number }> = ({ u, t }) => {
  const grow = ez(t, Q.button + 0.05, Q.button + 0.4, 0, 1);
  const open = ez(t, Q.button + 0.35, Q.button + 0.95, 0, 1, OUT);
  const W = mix(72, 192.7, open) * u;
  const press = 1 - 0.07 * (ez(t, Q.press - 0.16, Q.press, 0, 1, IO) - ez(t, Q.press, Q.press + 0.35, 0, 1));
  return (
    <div style={{ position: 'absolute', left: -W / 2, top: -36 * u, width: W, height: 72 * u, transform: `scale(${press * (1 + 0.025 * beat(t, Q.press + BEAT * 2))})` }}>
      <div style={{ position: 'absolute', inset: 0, borderRadius: 999, background: C.gold, transform: `scale(${open > 0 ? 1 : mix(0.13, 1, grow)})`, boxShadow: `inset 0 ${1.2 * u}px ${1.6 * u}px rgba(255,255,255,.5)`, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', left: 78 * u, top: 0, height: 72 * u, display: 'flex', alignItems: 'center', opacity: ez(t, Q.button + 0.5, Q.button + 0.8, 0, 1), transform: `translateX(${ez(t, Q.button + 0.5, Q.button + 1.05, 26, 0) * u}px)` }}>
          <T size={20.4 * u} style={{ color: C.bg, letterSpacing: -0.35 * u }}>
            Tinglash
          </T>
        </div>
      </div>
      <div style={{ position: 'absolute', left: 8 * u, top: 8 * u, width: 56 * u, height: 56 * u, borderRadius: 999, background: C.bg, display: 'grid', placeItems: 'center', transform: `scale(${ez(t, Q.button + 0.25, Q.button + 0.65, 0, 1)})` }}>
        <div style={{ transform: `translateX(${1.6 * u}px) rotate(${ez(t, Q.button + 0.3, Q.button + 0.9, -120, 0)}deg)` }}>
          <Play size={19 * u} id="pill" />
        </div>
      </div>
    </div>
  );
};

/** 3–4-sahna: tugma bosiladi → kamera orqaga ketadi va tugma telefon ichida ekani ko'rinadi → Mening to'lqinim. */
export const Wave: React.FC<{ t: number }> = ({ t }) => {
  const { w, h, tall } = useFmt();
  const ask = useAsk();
  const pull = ez(t, Q.press + 0.12, Q.press + 1.5, 0, 1, IO);
  const u0 = tall ? 4.7 : 5.4;
  const u1 = (tall ? 560 : 430) / 393;
  const u = Math.exp(mix(Math.log(u0), Math.log(u1), pull));
  const whip = ez(t, Q.road - 0.35, Q.road + 0.05, 0, 1, IN);
  const go = ez(t, Q.button - 0.05, Q.button + 0.45, 0, 1, IO);
  const orbit = t - Q.wave;
  const bx = mix(mix(ask.x, w / 2, go), tall ? w * 0.5 : w * 0.7, pull) - whip * w * 1.1;
  const by = mix(mix(ask.y, h / 2, go), (tall ? h * 0.63 : h * 0.53) + 21 * u1, pull) + Math.sin(t * 1.1) * 8 * pull;
  const rx = mix(12, 8, pull) + Math.sin(t * 0.8) * 1.5;
  const ry = mix(-9 + (t - Q.button) * 2, (tall ? -15 : -25) + orbit * 2.4, pull);
  const rz = mix(0, 4.5, pull);
  const flow = ez(t, Q.press + 0.05, Q.press + 1.6, 0, 1);
  const surge = ez(t, Q.endless - 0.1, Q.endless + 0.6, 0, 1);
  const flash = t < Q.press ? 0 : Math.exp(-(t - Q.press) * 4.5);
  const st = t * (1 + 0.15 * flow) + surge * (t - Q.endless) * 1.3;
  const amp = (tall ? 190 : 230) * (1 + 0.28 * surge) * (0.15 + 0.85 * flow) * (1 + 0.1 * beat(t, Q.press));
  const lit = ez(t, Q.button + 0.2, Q.button + 1.1, 0, 1);
  const cy = by - 21 * u;
  return (
    <AbsoluteFill>
      <Glow x={bx} y={by} r={w * (tall ? 1.1 : 0.62)} ry={h * (tall ? 0.45 : 0.8)} c="#b45309" o={lit * (0.5 + 0.12 * beat(t, Q.press))} />
      <Glow x={bx} y={by} r={150 * u} ry={90 * u} c="rgba(250,204,21,.55)" o={lit * (1 - 0.6 * pull)} />
      <div style={{ position: 'absolute', left: -w * 0.1 - whip * w * 0.9, top: cy - h * 0.5, width: w * 1.2, height: h, transform: 'rotate(-8deg)', opacity: flow, clipPath: `inset(-60% ${50 - 50 * flow}% -60% ${50 - 50 * flow}%)` }}>
        <Silk w={w * 1.2} h={h} t={st} amp={amp} spread={(tall ? 300 : 330) * (1 + 0.35 * surge)} n={64} sw={3} />
      </div>
      {t >= Q.press &&
        [0, 1, 2, 3].map((i) => {
          const p = ez(t, Q.press + i * 0.09, Q.press + 1.1 + i * 0.12, 0, 1);
          return (
            <div
              key={i}
              style={{ position: 'absolute', left: bx, top: by, width: 192 * u0 + p * w * 1.3, height: 72 * u0 + p * w * 1.3, transform: 'translate(-50%,-50%)', borderRadius: 9999, border: `${mix(14, 1, p)}px solid ${C.gold}`, opacity: (1 - p) * 0.8 }}
            />
          );
        })}
      <div style={{ position: 'absolute', left: bx, top: by, perspective: 2200, filter: whip > 0.02 && whip < 1 ? `blur(${whip * 10}px)` : undefined }}>
        <div style={{ position: 'absolute', left: -196.4 * u, top: -447 * u, opacity: ez(t, Q.press + 0.1, Q.press + 0.6, 0, 1), transformStyle: 'preserve-3d' }}>
          <Phone src="home" w={393 * u} rx={rx} ry={ry} rz={rz} origin={`${196.4 * u}px ${447 * u}px`} />
        </div>
        <div style={{ transform: `rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg) translateZ(2px)` }}>
          <Pill u={u} t={t} />
        </div>
      </div>
      <div style={{ position: 'absolute', left: -w * 0.1 - whip * w * 1.2, top: cy - h * 0.5 + h * (tall ? 0.17 : 0.3), width: w * 1.2, height: h, transform: 'rotate(-8deg)', opacity: 0.9 * ez(t, Q.press + 0.7, Q.press + 1.7, 0, 1), clipPath: `inset(-60% ${100 - 100 * ez(t, Q.press + 0.7, Q.press + 2, 0, 1)}% -60% 0)` }}>
        <Silk w={w * 1.2} h={h} t={st * 1.2 + 2.2} amp={90 * (1 + 0.5 * surge)} spread={70} n={18} sw={3.4} blur={1.2} />
      </div>
      <AbsoluteFill style={{ background: 'radial-gradient(circle at 50% 50%, #fff7d6, #facc15 45%, transparent 75%)', opacity: flash * 0.55 }} />
      {[
        { a: 'Mening', b: 'toʻlqinim', at: Q.wave, out: Q.endless - 0.4, s: tall ? 156 : 166 },
        { a: 'Va', b: 'toʻxtamaydi!', at: Q.endless, out: undefined, s: tall ? 150 : 152 },
      ].map((l) => (
        <div
          key={l.b}
          style={{ position: 'absolute', left: tall ? 0 : 120 - whip * w * 0.8, width: tall ? w : undefined, top: tall ? h * 0.1 : h * 0.31, display: 'flex', flexDirection: 'column', alignItems: tall ? 'center' : 'flex-start', opacity: 1 - whip, textShadow: '0 8px 60px rgba(0,0,0,.7)' }}
        >
          <Rise t={t} at={l.at} out={l.out} text={l.a} size={l.s} style={{ marginBottom: -l.s * 0.14 }} />
          <Rise t={t} at={l.at + 0.16} out={l.out && l.out + 0.05} text={l.b} size={l.s} color={C.gold} />
        </div>
      ))}
    </AbsoluteFill>
  );
};
