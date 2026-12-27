import type { Rgb } from '@zornavo/brand';

/**
 * "Kayfiyat osmoni" — xom WebGL1 fragment shader (bog'liqliksiz): domen-buzilgan fbm "ipak" osmon. Palitra 3 rangdan
 * (glow/wave/accent) iborat; `mix` — ijro energiyasi (0 — tinch nafas, 1 — ijro), `level`/`bass` — spektrdan,
 * `dim` — pauza (xiralashadi). Sahifadagi matn o'qilishi uchun pastki qism qorong'ilashtiriladi.
 */
const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';

export const SKY_FRAG = `precision highp float;
uniform vec2 uRes; uniform float uTime, uMix, uLv, uBass, uDim; uniform vec3 uC0, uC1, uC2;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+1.),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<5;i++){s+=a*vnoise(p);p=m*p;a*=.5;}return s;}
void main(){
  vec2 fc=gl_FragCoord.xy; vec2 uv=fc/uRes; vec2 p=(fc-.5*uRes)/uRes.y;
  float t=uTime*(.05+.08*uMix); float b=uBass*uMix;
  vec2 s=p*.85;
  vec2 q=vec2(fbm(s+vec2(0.,t)),fbm(s+vec2(5.2,1.3)-t));
  vec2 r=vec2(fbm(s+2.4*q+vec2(1.7,9.2)+t*1.3+b*.25),fbm(s+2.4*q+vec2(8.3,2.8)-t));
  float f=fbm(s+2.6*r);
  vec3 base=vec3(.04,.03,.05);
  vec3 col=mix(base,uC1,smoothstep(.15,.7,f));
  col=mix(col,uC0,smoothstep(.35,.95,f*length(q)*1.7));
  col=mix(col,uC2,smoothstep(.55,.9,r.y)*.6);
  float sh=pow(1.-abs(fract(f*2.2+r.x)-.5)*2.,18.);
  col+=mix(uC0,vec3(1.),.5)*sh*(.05+.25*uLv);
  float glow=exp(-length((uv-vec2(.5,.62))*vec2(1.1,1.6))*2.2);
  col+=uC0*glow*(.15+.35*b);
  col*=.62+.55*f+.3*b;
  col*=mix(1.,.3,smoothstep(.42,0.,uv.y));
  col*=1.-.45*uDim;
  col=1.-exp(-col*1.9);
  col+=(h21(fc+fract(uTime)*91.7)-.5)*.035;
  gl_FragColor=vec4(col,1.);
}`;

export interface SkyFrame {
  time: number;
  mix: number;
  level: number;
  bass: number;
  dim: number;
  palette: readonly [Rgb, Rgb, Rgb];
}

export interface SkyRenderer {
  render(f: SkyFrame): void;
  /** Kanvas o'lchami (piksel) — CSS o'lchami × masshtab. */
  resize(width: number, height: number): void;
  dispose(): void;
}

/** WebGL bo'lmasa yoki shader kompilyatsiya bo'lmasa — `null` (chaqiruvchi CSS fallback ko'rsatadi). */
export function createSkyRenderer(canvas: HTMLCanvasElement): SkyRenderer | null {
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = canvas.getContext('webgl', {
      antialias: false,
      alpha: false,
      premultipliedAlpha: false,
      powerPreference: 'low-power',
    });
  } catch {
    gl = null;
  }
  if (!gl) return null;
  const g = gl;
  const compile = (type: number, src: string) => {
    const sh = g.createShader(type);
    if (!sh) return null;
    g.shaderSource(sh, src);
    g.compileShader(sh);
    return g.getShaderParameter(sh, g.COMPILE_STATUS) ? sh : null;
  };
  const vs = compile(g.VERTEX_SHADER, VERT);
  const fs = compile(g.FRAGMENT_SHADER, SKY_FRAG);
  const prog = g.createProgram();
  if (!vs || !fs || !prog) return null;
  g.attachShader(prog, vs);
  g.attachShader(prog, fs);
  g.linkProgram(prog);
  if (!g.getProgramParameter(prog, g.LINK_STATUS)) return null;
  g.useProgram(prog);
  const buf = g.createBuffer();
  g.bindBuffer(g.ARRAY_BUFFER, buf);
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  const loc = g.getAttribLocation(prog, 'p');
  g.enableVertexAttribArray(loc);
  g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
  const u = (n: string) => g.getUniformLocation(prog, n);
  const U = {
    res: u('uRes'),
    time: u('uTime'),
    mix: u('uMix'),
    lv: u('uLv'),
    bass: u('uBass'),
    dim: u('uDim'),
    c0: u('uC0'),
    c1: u('uC1'),
    c2: u('uC2'),
  };
  return {
    resize(w, h) {
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      g.viewport(0, 0, w, h);
    },
    render(f) {
      if (g.isContextLost()) return;
      g.uniform2f(U.res, canvas.width, canvas.height);
      g.uniform1f(U.time, f.time);
      g.uniform1f(U.mix, f.mix);
      g.uniform1f(U.lv, f.level);
      g.uniform1f(U.bass, f.bass);
      g.uniform1f(U.dim, f.dim);
      g.uniform3fv(U.c0, f.palette[0]);
      g.uniform3fv(U.c1, f.palette[1]);
      g.uniform3fv(U.c2, f.palette[2]);
      g.drawArrays(g.TRIANGLES, 0, 3);
    },
    dispose() {
      g.deleteProgram(prog);
      g.deleteShader(vs);
      g.deleteShader(fs);
      g.deleteBuffer(buf);
    },
  };
}
