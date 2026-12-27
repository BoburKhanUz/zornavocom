import React from 'react';
import { AbsoluteFill, Audio, Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import tl from '../storyboard/timeline.json';
import { ez, IO, mix, OUT, Rise } from './anim';
import { Genres, Lyrics, Moods } from './Features';
import { Dawn, Wave } from './Hero';
import { C, Fonts, Glow, Lens, Play, Silk, useFmt } from './kit';

const Q = tl.cues;

/** 8-sahna: oltin Play logodagi o'z joyiga tushadi. Logo — tasdiqlangan mark.svg, faqat ikki qatlamga ajratilgan. */
const End: React.FC<{ t: number }> = ({ t }) => {
  const { w, h, tall } = useFmt();
  const m = tall ? 450 : 350;
  const cx = w / 2;
  const my = tall ? h * 0.335 : h * 0.33;
  const gx = cx + ((628 - 380) / 760) * m;
  const gy = my + ((406 - 380) / 760) * m;
  const p = ez(t, Q.end - 0.12, Q.land, 0, 1, IO);
  const y0 = h * (tall ? 0.52 : 0.54);
  const arc = Math.sin(p * Math.PI);
  const x = mix(cx, gx, p) + arc * (tall ? 200 : 300);
  const y = mix(y0, gy, p) - arc * (tall ? 260 : 150);
  const pop = ez(t, Q.end - 0.2, Q.end + 0.1, 0, 1);
  const size = mix(mix(30, tall ? 300 : 250, pop), m * 0.42, ez(t, Q.end + 0.25, Q.land, 0, 1, IO));
  const landed = t >= Q.land;
  const hit = landed ? Math.exp(-(t - Q.land) * 5) : 0;
  const wipe = ez(t, Q.end + 0.3, Q.land + 0.02, 0, 100, IO);
  const box: React.CSSProperties = { position: 'absolute', left: 0, top: 0, width: m, height: m };
  const ww = tall ? 720 : 640;
  const wy = my + m / 2 + (tall ? 70 : 46);
  const wh = (ww * 100.45) / 654.55;
  return (
    <AbsoluteFill>
      <Glow x={cx} y={my} r={h * (tall ? 0.36 : 0.66)} c="#a16207" o={ez(t, Q.end, Q.land, 0, 0.45) + hit * 0.5} />
      <div style={{ position: 'absolute', left: -w * 0.1, top: h * (tall ? 0.14 : 0), opacity: ez(t, Q.land, Q.land + 1.4, 0, 0.3) }}>
        <Silk id="s3" w={w * 1.2} h={h * (tall ? 0.45 : 0.8)} t={t * 0.55} amp={tall ? 120 : 130} spread={260} n={40} sw={1.6} blur={2} />
      </div>
      {landed &&
        [0, 1].map((i) => {
          const r = ez(t, Q.land + i * 0.1, Q.land + 1.1 + i * 0.2, 0, 1);
          return <div key={i} style={{ position: 'absolute', left: cx, top: my, width: m + r * w * 0.9, height: m + r * w * 0.9, transform: 'translate(-50%,-50%)', borderRadius: 9999, border: `${mix(10, 1, r)}px solid ${C.gold}`, opacity: (1 - r) * 0.6 }} />;
        })}
      <div style={{ position: 'absolute', left: cx - m / 2, top: my - m / 2, width: m, height: m, transform: `scale(${1 + hit * 0.07})` }}>
        <Img src={staticFile('brand/mark-ribbon.svg')} style={{ ...box, clipPath: `inset(-5% ${100 - wipe}% -5% -5%)`, transform: `translateX(${mix(-50, 0, wipe / 100)}px)` }} />
        <Img src={staticFile('brand/mark-gold.svg')} style={{ ...box, opacity: landed ? 1 : 0 }} />
      </div>
      {!landed && t > Q.end - 0.2 && (
        <>
          <Glow x={x} y={y} r={size} c="#fde68a" o={0.45} />
          <div style={{ position: 'absolute', left: x - size / 2, top: y - size / 2, transform: `rotate(${ez(t, Q.end - 0.2, Q.land, -300, 0, OUT)}deg)`, opacity: pop }}>
            <Play size={size} id="end" />
          </div>
        </>
      )}
      <div style={{ position: 'absolute', left: cx - ww / 2, top: wy, width: ww, height: wh, overflow: 'hidden' }}>
        <Img src={staticFile('brand/wordmark.svg')} style={{ width: ww, transform: `translateY(${ez(t, Q.land + 0.08, Q.land + 0.75, 105, 0)}%)` }} />
      </div>
      <div style={{ position: 'absolute', left: 0, width: w, top: wy + wh + (tall ? 58 : 36), display: 'flex', justifyContent: 'center' }}>
        <Rise t={t} at={Q.tag} text="Izlaganingiz — shu yerda" size={tall ? 80 : 70} weight={600} color={C.gold} step={0.03} />
      </div>
      <div style={{ position: 'absolute', left: 0, width: w, top: wy + wh + (tall ? 186 : 146), display: 'flex', justifyContent: 'center' }}>
        <Rise t={t} at={Q.url} text="zornavo.com" size={46} weight={500} color="#d4d4d8" step={0.02} style={{ letterSpacing: 0 }} />
      </div>
    </AbsoluteFill>
  );
};

export const Promo: React.FC<{ music: boolean }> = ({ music }) => {
  const { fps } = useVideoConfig();
  const t = useCurrentFrame() / fps;
  return (
    <AbsoluteFill style={{ background: C.bg, overflow: 'hidden' }}>
      <Fonts />
      {t < Q.button + 0.2 && <Dawn t={t} />}
      {t >= Q.button - 0.05 && t < Q.road + 0.1 && <Wave t={t} />}
      {t >= Q.road - 0.3 && t < Q.lyrics + 0.1 && <Moods t={t} />}
      {t >= Q.lyrics - 0.12 && t < Q.genres + 0.05 && <Lyrics t={t} />}
      {t >= Q.genres - 0.14 && t < Q.end + 0.15 && <Genres t={t} />}
      {t >= Q.end - 0.25 && <End t={t} />}
      <Lens />
      <Audio src={staticFile(`audio/${music ? 'mix' : 'mix-nomusic'}.wav`)} />
    </AbsoluteFill>
  );
};
