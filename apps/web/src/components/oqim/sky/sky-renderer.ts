import type { Rgb } from '@zornavo/brand';

/**
 * "Kayfiyat osmoni" — xom WebGL1 fragment shader (bog'liqliksiz): markazdagi tugma ortida yumshoq nur va undan yon
 * tomonlarga taralgan to'lqin chiziqlari; chekkalar sahifa foniga singadi. Palitra 3 rangdan (glow/wave/accent) iborat; `mix` — ijro energiyasi (0 — tinch nafas, 1 — ijro), `level`/`bass` — spektrdan,
 * `dim` — pauza (xiralashadi).
 */
const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';

export const SKY_FRAG = `precision highp float;
uniform vec2 uRes; uniform float uTime, uMix, uLv, uBass, uDim; uniform vec3 uC0, uC1, uC2;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+1.),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<5;i++){s+=a*vnoise(p);p=m*p;a*=.5;}return s;}
void main(){
  vec2 fc=gl_FragCoord.xy; vec2 uv=fc/uRes; float asp=uRes.x/uRes.y;
  vec2 p=(uv-vec2(.5,.585))*vec2(asp,1.); float t=uTime*(.10+.10*uMix), b=uBass*uMix;
  vec2 q=vec2(fbm(p*1.5+vec2(0.,t)),fbm(p*1.5+vec2(5.2,1.3)-t))-.5;
  vec2 w=p+q*.42; w.x/=max(1.,asp*.72);
  float r=length(w*vec2(.92,1.12)), n=fbm(p*2.1+q*2.+t*.6);
  vec3 edge=uC1*vec3(1.25,.5,.8);
  float size=.40+.05*sin(uTime*.6)*(1.-uMix)+.12*b;
  float body=exp(-pow(r/size,2.)*1.9);
  vec3 col=edge*exp(-pow(r/(size*1.75),2.)*1.8)*(.35+.9*n);
  col+=uC1*body*(.55+.9*n);
  col+=uC0*exp(-pow(r/(size*.62),2.)*1.7)*(.35+.5*n+.35*b);
  float x=p.x/max(asp,.6), env=exp(-x*x*7.);
  for(int i=0;i<4;i++){
    float k=float(i), a=(.045+.02*k)*(.55+.9*uLv+.8*b);
    float y=sin(x*(7.+k*1.7)+uTime*(.55+.17*k)*(1.+uMix)+k*1.9)*a*env+sin(x*3.1-uTime*.4+k)*.03+q.y*.10;
    float d=abs(p.y-y);
    col+=mix(uC2,uC0,k*.25)*(.0024/(d+.0035)+.10*exp(-d*26.))*env*(.42+.5*uMix);
  }
  col*=1.-.4*uDim;
  col=1.-exp(-col*1.45);
  col+=vec3(.035,.035,.043);
  col+=(h21(fc+fract(uTime)*91.7)-.5)*.022;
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

/** Videokartasiz qurilmada WebGL'ni protsessor chizadi: har kadr asosiy ishni sekinlashtiradi. */
export const isSoftwareRenderer = (name: string) =>
  /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);

function rendererName(gl: WebGLRenderingContext): string {
  const name = String(gl.getParameter(gl.RENDERER) ?? '');
  // Chrome/Safari haqiqiy nomni faqat kengaytma orqali beradi; Firefox — to'g'ridan-to'g'ri.
  if (!/webkit/i.test(name)) return name;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '') : name;
}

/** WebGL bo'lmasa, dasturiy (GPU'siz) bo'lsa yoki shader kompilyatsiya bo'lmasa — `null` (chaqiruvchi CSS fallback ko'rsatadi). */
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
  if (isSoftwareRenderer(rendererName(gl))) {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return null;
  }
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
