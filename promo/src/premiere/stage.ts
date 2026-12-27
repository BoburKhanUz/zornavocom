import * as THREE from 'three';
import { BACK, beat, BEAT, ez, IN, IO, mix, OUT, rnd } from '../anim';
import { FONT } from '../kit';
import { Q } from './cues';
import { Post } from './post';
import { canvasTex, coverArray, img, imgTex, studio } from './tex';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const col = (s: string) => new THREE.Color(s);
const smooth = (x: number) => x * x * (3 - 2 * x);
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const FLOOR = -2.7;
const SLATS = 46;
const PH = V(0, 0, -78); // telefon turadigan joy
const PX = 2.05;
const WALL = V(0, 0, -150); // javon markazi
const R = 15;
const PITCH = 1.24;
const STEP = 0.0835; // javon yoyi radiusi

const ROUND = `float rr(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }`;

export const loadAssets = async () => {
  await Promise.all(['800', '600'].map((w) => document.fonts.load(`${w} 100px ${FONT}`, 'Zoʻr')));
  const [covers, home, search, player, lyrics, mark, ribbon, word] = await Promise.all(
    ['premiere/covers.jpg', 'screens/home.png', 'screens/search.png', 'screens/player.png', 'screens/lyrics.png', 'brand/mark.svg', 'brand/mark-ribbon.svg', 'brand/wordmark.svg'].map(img),
  );
  return { covers, home, search, player, lyrics, mark, ribbon, word };
};
type Assets = Awaited<ReturnType<typeof loadAssets>>;

export class Stage {
  gl: THREE.WebGLRenderer;
  post: Post;
  scene = new THREE.Scene();
  cam: THREE.PerspectiveCamera;
  tall: boolean;
  private slats: THREE.InstancedMesh;
  private back: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private logo = new THREE.Group();
  private logoFace: THREE.MeshBasicMaterial;
  private wordM: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private wordTex: THREE.Texture;
  private covers: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private order: { d: number; i: number; m: THREE.Matrix4; c: number; l: number }[] = [];
  private phone = new THREE.Group();
  private screen: THREE.ShaderMaterial;
  private field: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private burst: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private dust: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private rings: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = [];
  private words: { m: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; at: number; z: number; x: number; y: number }[] = [];
  private shelf = new THREE.Group();
  private shelfMat = new THREE.MeshBasicMaterial({ color: '#facc15', toneMapped: false });
  private floor: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private N = 520;

  constructor(canvas: HTMLCanvasElement, private w: number, private h: number, a: Assets) {
    this.tall = h > w;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.gl.setSize(w, h, false);
    this.gl.toneMapping = THREE.NoToneMapping;
    this.gl.setClearColor('#040405', 1);
    this.cam = new THREE.PerspectiveCamera(40, w / h, 0.05, 220);
    this.post = new Post(this.gl, w, h);
    this.scene.environment = studio(this.gl);

    // --- Parda: aylanadigan metall ustunlar
    this.slats = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 26, 0.07), new THREE.ShaderMaterial({
      uniforms: { s1: { value: -9 }, s2: { value: 9 }, on: { value: 0 }, warm: { value: 0 } },
      vertexShader: 'varying vec3 w, n; varying float ex; void main(){ vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.); w = p.xyz; n = normalize(mat3(modelMatrix * instanceMatrix) * normal); ex = position.x * 4.; gl_Position = projectionMatrix * viewMatrix * p; }',
      // Metall: har ustun bir oz boshqa burchakda, shu sabab yorug'lik chiziqlari ustundan ustunga "yuguradi".
      fragmentShader: `uniform float s1, s2, on, warm; varying vec3 w, n; varying float ex;
        void main(){ float x = w.x + n.x * 2.2 + ex * .55; float y = .35 + .65 * exp(-pow((w.y - 2.6) * .24, 2.));
          vec3 c = vec3(.006, .006, .008) + vec3(.95, .93, 1.) * .15 * exp(-pow((x - s1) * .75, 2.)) + vec3(1., .56, .17) * .2 * exp(-pow((x - s2) * .5, 2.));
          c += vec3(.02, .019, .022) * (1. - abs(ex)); c += vec3(.16) * smoothstep(.93, 1., abs(ex)) * (exp(-pow((w.x - s1) * .4, 2.)) + .08);
          c += vec3(1., .5, .1) * warm * exp(-abs(w.x) * .55) * (.05 + .8 * abs(n.x));
          gl_FragColor = vec4(c * y * on, 1.); }`,
    }), SLATS);
    this.slats.frustumCulled = false;
    this.back = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 34),
      new THREE.ShaderMaterial({
        uniforms: { k: { value: 0 }, core: { value: 0.2 }, c1: { value: V(1, 0.72, 0.2) }, c2: { value: V(0.5, 0.13, 0.01) } },
        vertexShader: 'varying vec2 v; void main(){ v = (uv - .5) * vec2(60., 34.); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: 'varying vec2 v; uniform float k, core; uniform vec3 c1, c2; void main(){ float d = length(v * vec2(1., .8)); float g = exp(-d * core) ; gl_FragColor = vec4(mix(c2, c1, g) * g * k, 1.); }',
      }),
    );
    this.back.position.z = -7;

    // --- Logo: old tomoni — tasdiqlangan SVG'ning o'zi; qalinlik orqasidagi qatlamlardan
    const face = imgTex(a.mark, 1520, 1520);
    this.logoFace = new THREE.MeshBasicMaterial({ map: face, transparent: true, alphaTest: 0.02, toneMapped: false });
    const LS = 3.5;
    const g = new THREE.PlaneGeometry(LS, LS);
    const side = canvasTex(760, 760, (c) => {
      c.drawImage(a.mark, 0, 0, 760, 760);
      c.globalCompositeOperation = 'source-atop';
      const l = c.createLinearGradient(0, 0, 760, 0);
      l.addColorStop(0, '#6b6b73');
      l.addColorStop(0.55, '#3a3a40');
      l.addColorStop(0.7, '#a16207');
      l.addColorStop(1, '#713f12');
      c.fillStyle = l;
      c.fillRect(0, 0, 760, 760);
    });
    const sideMat = new THREE.MeshBasicMaterial({ map: side, alphaTest: 0.5, toneMapped: false });
    for (let i = 14; i > 0; i--) {
      const m = new THREE.Mesh(g, sideMat);
      m.position.z = -i * 0.022;
      this.logo.add(m);
    }
    const f = new THREE.Mesh(g, this.logoFace);
    f.renderOrder = 5;
    this.logo.add(f);
    this.wordTex = imgTex(a.word, 2618, 402);
    this.wordM = new THREE.Mesh(new THREE.PlaneGeometry(5.4, (5.4 * 402) / 2618), new THREE.MeshBasicMaterial({ map: this.wordTex, transparent: true, toneMapped: false }));
    this.wordM.renderOrder = 5;

    // --- Muqovalar
    const cg = new THREE.PlaneGeometry(1, 1);
    cg.setAttribute('ci', new THREE.InstancedBufferAttribute(new Float32Array(this.N), 1));
    cg.setAttribute('li', new THREE.InstancedBufferAttribute(new Float32Array(this.N), 1));
    this.covers = new THREE.InstancedMesh(
      cg,
      new THREE.ShaderMaterial({
        transparent: true,
        side: THREE.DoubleSide,
        extensions: { derivatives: true } as never,
        uniforms: { map: { value: coverArray(a.covers) }, focus: { value: 8 }, ap: { value: 0 }, fog: { value: 0.03 }, sweep: { value: -1 }, tint: { value: V(1, 1, 1) } },
        vertexShader: `attribute float ci, li; varying vec2 v; varying float c, l, d, f; varying vec3 wp;
          void main(){ v = uv; c = ci; l = li; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); wp = w.xyz; vec4 m = viewMatrix * w; d = -m.z;
            vec3 n = normalize(mat3(viewMatrix * modelMatrix * instanceMatrix) * vec3(0., 0., 1.)); f = abs(dot(n, normalize(m.xyz))); gl_Position = projectionMatrix * m; }`,
        fragmentShader: `precision highp sampler2DArray; uniform sampler2DArray map; uniform float focus, ap, fog, sweep; uniform vec3 tint; varying vec2 v; varying float c, l, d, f; varying vec3 wp;
          ${ROUND}
          void main(){ float b = clamp(abs(1. / d - 1. / focus) * ap, 0., 5.5); float s = rr(v - .5, vec2(.5), .07); float e = max(fwidth(s), .012 * b * b * .35);
            float al = 1. - smoothstep(-e, 0., s); if (al < .01) discard;
            vec3 t = texture(map, vec3(v.x, 1. - v.y, floor(c + .5)), b).rgb;
            t *= .32 + .78 * f; t += vec3(1., .95, .8) * smoothstep(-.02, -.004, s) * .28 * f;
            float g = v.x + v.y * .5 + wp.x * .06 - sweep; t += vec3(1., .9, .65) * exp(-g * g * 26.) * .32;
            gl_FragColor = vec4(t * tint * l * exp(-d * fog), al); }`,
      }),
      this.N,
    );
    this.covers.frustumCulled = false;
    for (let i = 0; i < this.N; i++) this.order.push({ d: 0, i, m: new THREE.Matrix4(), c: 0, l: 1 });

    // --- Telefon
    const pw = 1.9;
    const ph = (pw * 852) / 393;
    const shape = (w0: number, h0: number, r: number) => {
      const s = new THREE.Shape();
      const x = -w0 / 2;
      const y = -h0 / 2;
      s.moveTo(x + r, y);
      s.lineTo(x + w0 - r, y).absarc(x + w0 - r, y + r, r, -Math.PI / 2, 0, false);
      s.lineTo(x + w0, y + h0 - r).absarc(x + w0 - r, y + h0 - r, r, 0, Math.PI / 2, false);
      s.lineTo(x + r, y + h0).absarc(x + r, y + h0 - r, r, Math.PI / 2, Math.PI, false);
      s.lineTo(x, y + r).absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
      return s;
    };
    const body = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape(pw + 0.07, ph + 0.07, 0.31), { depth: 0.13, bevelEnabled: true, bevelSize: 0.022, bevelThickness: 0.022, bevelSegments: 4, curveSegments: 20 }),
      new THREE.MeshStandardMaterial({ color: '#8d8a84', metalness: 1, roughness: 0.22, envMapIntensity: 1.5 }),
    );
    body.position.z = -0.155;
    const scr = [a.home, a.search, a.player, a.lyrics].map((i) => imgTex(i, 1179, 2556));
    this.screen = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: { A: { value: scr[1] }, B: { value: scr[0] }, k: { value: 0 }, at: { value: new THREE.Vector2(0.5, 0.47) }, gl: { value: 0 }, press: { value: 0 }, lum: { value: 1 } },
      vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D A, B; uniform float k, gl, press, lum; uniform vec2 at; varying vec2 v; ${ROUND}
        void main(){ vec2 S = vec2(1., 2.168); float s = rr((v - .5) * S, S * .5, .145); float al = 1. - smoothstep(-.004, .001, s); if (al < .01) discard;
          float r = length((v - at) * S); float m = 1. - smoothstep(k * 2.3 - .06, k * 2.3, r); m *= step(.001, k);
          vec2 q = v + (v - at) * .05 * exp(-pow((r - k * 2.3) * 7., 2.)) * step(.001, k) * (1. - k);
          vec3 c = mix(texture2D(A, q).rgb, texture2D(B, q).rgb, m);
          c += vec3(1., .85, .4) * exp(-pow((r - k * 2.3) * 12., 2.)) * .9 * step(.001, k) * (1. - k);
          c *= 1. - .22 * press * smoothstep(.02, -.02, rr((v - at) * S, vec2(.245, .092), .09));
          float isl = rr((v - vec2(.5, .966)) * S, vec2(.145, .04), .04); c *= smoothstep(-.004, .004, isl);
          float g = v.x * .9 + v.y * .5 - gl; c += vec3(1.) * (exp(-g * g * 60.) * .1 + exp(-pow(g - .22, 2.) * 400.) * .06);
          gl_FragColor = vec4(c * lum, al); }`,
    });
    const s = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), this.screen);
    s.position.z = 0.004;
    const glass = new THREE.Mesh(new THREE.ShapeGeometry(shape(pw + 0.075, ph + 0.075, 0.312), 20), new THREE.MeshBasicMaterial({ color: '#030304' }));
    glass.position.z = -0.0005;
    this.phone.add(body, glass, s);
    (this.phone.userData as { tex: THREE.Texture[] }).tex = scr;

    // --- Musiqa maydoni: nuqtalardan to'lqin
    const nx = 230;
    const nz = 120;
    const pos = new Float32Array(nx * nz * 3);
    for (let i = 0; i < nx * nz; i++) pos.set([((i % nx) / (nx - 1) - 0.5) * 46, rnd(i), (Math.floor(i / nx) / (nz - 1) - 0.5) * 30], i * 3);
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.field = new THREE.Points(
      fg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { t: { value: 0 }, amp: { value: 0 }, wave: { value: -1 }, a: { value: col('#facc15') }, b: { value: col('#ea580c') }, px: { value: h / 1080 }, on: { value: 0 }, bt: { value: 0 } },
        vertexShader: `uniform float t, amp, wave, px, bt; varying float H, F;
          void main(){ vec3 p = position; float r = length(p.xz); float s = position.y; p.y = 0.;
            float y = sin(p.x * .42 + t * 1.5) * cos(p.z * .5 - t * 1.1) + .6 * sin(p.x * .9 - t * 2.1 + p.z * .35) + .35 * sin(p.z * 1.6 + t * 2.6 + p.x * .2);
            float ring = exp(-pow((r - wave) * .55, 2.)) * 2.6 / (1. + wave * .09);
            H = clamp((y + 1.2) * .42, 0., 1.) + ring * .5; p.y = (y * (.45 + .3 * bt) + ring) * amp; p.y *= .35 + .65 * smoothstep(1.5, 9., r);
            vec4 m = modelViewMatrix * vec4(p, 1.); float d = -m.z; F = exp(-d * .055) * smoothstep(.4, 2.5, d); gl_PointSize = px * (24. + 34. * H) * (.6 + .7 * s) / d * 1.7; gl_Position = projectionMatrix * m; }`,
        fragmentShader: `uniform vec3 a, b; uniform float on; varying float H, F; void main(){ float r = length(gl_PointCoord - .5) * 2.; float k = 1. - smoothstep(.55, 1., r); if (k < .01) discard; gl_FragColor = vec4(mix(b * .35, a * 1.5, clamp(H, 0., 1.4)) * F * on, k); }`,
      }),
    );
    this.field.frustumCulled = false;

    // --- Portlash uchqunlari va chang
    const pts = (n: number, fs: string, vs: string, uni: Record<string, THREE.IUniform>) => {
      const b = new THREE.BufferGeometry();
      const p = new Float32Array(n * 3);
      const r = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const z = rnd(i + 0.3) * 2 - 1;
        const q = rnd(i + 900) * Math.PI * 2;
        const c = Math.sqrt(1 - z * z);
        p.set([c * Math.cos(q), c * Math.sin(q), z], i * 3);
        r[i] = rnd(i + 4000);
      }
      b.setAttribute('position', new THREE.BufferAttribute(p, 3));
      b.setAttribute('r', new THREE.BufferAttribute(r, 1));
      const m = new THREE.Points(b, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: uni, vertexShader: vs, fragmentShader: fs }));
      m.frustumCulled = false;
      return m;
    };
    this.burst = pts(
      2600,
      `varying float L; varying float hot; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(mix(vec3(1., .45, .08), vec3(1.6, 1.2, .5), hot) * L, 1. - smoothstep(.3, 1., r)); }`,
      `attribute float r; uniform float t, px; varying float L; varying float hot;
        void main(){ float v = 2. + 13. * r * r; vec3 p = position * (v * (1. - exp(-t * 2.4)) / 1.4 + .4); p.y -= t * t * .7 * r; hot = exp(-t * 2.) ; L = smoothstep(0., .03, t) * exp(-t * (1.1 + r)) * (.5 + .5 * sin(r * 90. + t * 24. * r)) * 1.4;
          vec4 m = modelViewMatrix * vec4(p, 1.); gl_PointSize = px * (10. + 34. * fract(r * 7.)) / -m.z * 1.8; gl_Position = projectionMatrix * m; }`,
      { t: { value: -1 }, px: { value: h / 1080 } },
    );
    this.dust = pts(
      520,
      `varying float L; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(1., .82, .45) * L, (1. - smoothstep(0., 1., r)) * .8); }`,
      `attribute float r; uniform float t, px, on; varying float L;
        void main(){ vec3 p = position * vec3(9., 5., 7.) * (.3 + r); p += vec3(sin(t * .3 + r * 40.), sin(t * .22 + r * 70.) + t * .06, cos(t * .25 + r * 20.)) * .5; vec4 m = modelViewMatrix * vec4(p, 1.);
          float d = -m.z; L = on * (.25 + .75 * pow(.5 + .5 * sin(t * 1.3 + r * 200.), 3.)) * smoothstep(.3, 1.5, d); gl_PointSize = px * (14. + 40. * r * r * r) / d * (1. + 2.5 * smoothstep(3., .8, d)); gl_Position = projectionMatrix * m; }`,
      { t: { value: 0 }, px: { value: h / 1080 }, on: { value: 0 } },
    );

    // --- Zarba halqalari
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          uniforms: { k: { value: 0 }, c: { value: col('#facc15') } },
          vertexShader: 'varying vec2 v; void main(){ v = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
          fragmentShader: 'varying vec2 v; uniform float k; uniform vec3 c; void main(){ float r = length(v); float w = mix(.05, .01, k); float a = exp(-pow((r - .9) / w, 2.)) + .3 * smoothstep(.5, .9, r) * step(r, .9); gl_FragColor = vec4(c * 1.8, a * (1. - k) * (1. - k) * (1. - smoothstep(.94, 1., r))); }',
        }),
      );
      this.rings.push(m);
    }

    // --- Janr so'zlari: fazoda turadi, kamera ichidan o'tadi
    const W: [string, string][] = [
      ['Milliy pop', '#fde047'],
      ['Hip-hop', '#ffffff'],
      ['Retro', '#7dd3fc'],
      ['Maqom', '#5eead4'],
    ];
    W.forEach(([s0, c0], i) => {
      const tx = canvasTex(1800, 420, (c) => {
        c.font = `800 330px ${FONT}`;
        c.letterSpacing = '-11px';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillStyle = c0;
        c.fillText(s0, 905, 214);
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.1), new THREE.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      m.renderOrder = 4;
      this.words.push({ m, at: Q.genre[i], z: 0, x: this.tall ? 0 : [-0.7, 0.9, -0.5, 0][i], y: [0.25, -0.35, 0.3, 0][i] });
      this.scene.add(m);
    });

    // --- Javon tokchalari
    const dark = new THREE.MeshStandardMaterial({ color: '#17130c', metalness: 0.9, roughness: 0.35, side: THREE.DoubleSide });
    const niche = this.niche();
    for (let r = -6; r <= 7; r++) {
      const y = r * PITCH;
      const cut = y > niche.bot + 0.3 && y < niche.top - 0.3 ? Math.asin(niche.x / R) + 0.012 : 0;
      for (const [a0, len] of cut ? [[-1.5, 1.5 - cut], [cut, 1.5 - cut]] : [[-1.5, 3]]) {
        const lip = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.62, R - 0.62, 0.035, 90, 1, true, Math.PI + a0, len), this.shelfMat);
        lip.position.y = y;
        const board = new THREE.Mesh(new THREE.RingGeometry(R - 0.62, R + 0.4, 80, 1, Math.PI / 2 + a0, len), dark);
        board.rotation.x = -Math.PI / 2;
        board.position.y = y;
        this.shelf.add(lip, board);
      }
    }
    this.shelf.position.copy(WALL).add(V(0, 0, R));

    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 60),
      new THREE.ShaderMaterial({
        transparent: true,
        uniforms: { o: { value: 0.86 }, f: { value: 1 } },
        vertexShader: 'varying float z; void main(){ z = (modelMatrix * vec4(position, 1.)).z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: 'uniform float o, f; varying float z; void main(){ gl_FragColor = vec4(0., 0., 0., f * mix(o, 1., smoothstep(0., 5., z))); }',
      }),
    );
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = FLOOR;
    this.floor.renderOrder = 3;
    this.scene.add(this.back, this.slats, this.logo, this.wordM, this.covers, this.phone, this.field, this.burst, this.dust, ...this.rings, this.shelf, this.floor);
  }

  /** Javon o'rtasidagi logo uchun bo'sh joy. */
  private niche() {
    return this.tall ? { x: 2.5, top: 5 * PITCH, bot: -2 * PITCH } : { x: 2.75, top: 3 * PITCH, bot: -1 * PITCH };
  }

  /** Kamera — bitta uzluksiz yurish. */
  private camera(t: number) {
    const { cam, tall } = this;
    const look = V();
    cam.up.set(0, 1, 0);
    let fov = tall ? 58 : 38;
    if (t < Q.dive + 0.62) {
      const push = ez(t, 0, Q.boom, 0, 1, (x) => x);
      const d = ez(t, Q.dive - 0.35, Q.dive + 0.62, 0, 1, IN);
      const kick = t > Q.boom ? Math.exp(-(t - Q.boom) * 3.2) : 0;
      const z = mix(mix(tall ? 13.5 : 13, tall ? 9.2 : 9.4, smooth(push)), tall ? 11 : 9, ez(t, Q.boom, Q.boom + 1.2, 0, 1));
      const s = Math.sin(t * 90) * kick * 0.05;
      // Logo'dagi oltin Play markazi: (628-380)/760·3.5, -(406-380)/760·3.5
      cam.position.set(mix(Math.sin(t * 0.25) * 0.5 * (1 - push), 1.142, d) + s, mix(mix(-1.35, 0.1, smooth(push)) + kick * 0.12, 0.88 - 0.12, d) - s, mix(z - kick * 1.6, -5, d));
      look.set(mix(0, 1.142, d), mix(mix(0.6, 0.1, push), 0.76, d), mix(-3, -16, d));
      cam.position.lerp(V(cam.position.x, cam.position.y, cam.position.z), 1);
      fov = mix(fov, fov + 30, d);
    } else if (t < Q.whip) {
      const a = ez(t, Q.dive + 0.62, Q.gather + 1.1, 0, 1, (x) => 1 - Math.pow(1 - x, 1.7));
      const z0 = mix(-6, PH.z + (tall ? 8.6 : 7.6), a);
      fov = mix(fov + 30, fov, ez(t, Q.dive + 0.62, Q.dive + 1.8, 0, 1));
      const roll = Math.sin(a * Math.PI) * 0.32;
      cam.up.set(Math.sin(roll), Math.cos(roll), 0);
      const near = ez(t, Q.tap - 0.25, Q.press - 0.2, 0, 1, IO);
      const pull = ez(t, Q.press + 0.05, Q.press + 1.5, 0, 1, IO);
      const orbit = ez(t, Q.press, Q.whip, 0, 1, (x) => x);
      const dive = ez(t, Q.whip - 0.45, Q.whip, 0, 1, IN);
      const px = tall ? 0 : PX;
      const p = V(1.1 * (1 - a) * Math.cos(t), 0.76 * (1 - a) + Math.sin(t * 0.7) * 0.05, z0);
      const c = V(px * 0.96, PH.y + this.phoneY(t) + 0.02, PH.z + (tall ? 2.5 : 2.05));
      const o = V(mix(tall ? 1.5 : -0.4, tall ? -1.2 : 1.6, orbit), mix(1.7, 1.15, orbit), PH.z + mix(tall ? 9.6 : 8.6, tall ? 8.8 : 7.8, orbit));
      p.lerp(c, near).lerp(o, pull).lerp(V(px, this.phoneY(t) - 0.55, PH.z + 0.9), dive);
      look.set(0, 0, z0 - 10).lerp(V(px, this.phoneY(t) + 0.02, PH.z), near).lerp(V(mix(0, px, dive), mix(tall ? 0.55 : 0.1, this.phoneY(t) - 0.55, dive), PH.z), pull);
      cam.position.copy(p);
    } else {
      const lyr = t < Q.shelf;
      if (lyr) {
        const k = (t - Q.whip) / (Q.shelf - Q.whip);
        cam.position.set(mix(-1, 1, k), 1.5 - k * 0.4, PH.z + 9 - k * 2.2);
        look.set(0, 1.6, PH.z - 6);
        fov += 8;
      } else {
        const a = ez(t, Q.shelf, Q.name + 0.35, 0, 1, OUT);
        const b = ez(t, Q.name, Q.today, 0, 1, IO);
        const c = ez(t, Q.today - 0.5, Q.today + 1.6, 0, 1, IO);
        const kick = t > Q.name ? Math.exp(-(t - Q.name) * 4) : 0;
        const far = tall ? 17.5 : 12.6;
        cam.position.set(mix(mix(5.5, 0.9, a), -0.7 * (1 - c), b) + Math.sin(t * 0.5) * 0.12, mix(mix(3, 0.2, a), 0.15, b), WALL.z + mix(mix(3.6, far, a), far + 1.1, b) - c * 1.2 - kick * 0.7);
        look.set(mix(-3, 0, a), mix(1, tall ? -0.4 : -0.35, a), WALL.z);
        const roll = (1 - a) * 0.25;
        cam.up.set(Math.sin(roll), Math.cos(roll), 0);
      }
    }
    cam.fov = fov;
    cam.updateProjectionMatrix();
    cam.lookAt(look);
    cam.updateMatrixWorld();
  }
  private phoneY(t: number) {
    const base = this.tall ? -0.9 : 0;
    return base + Math.sin(t * 1.2) * 0.05 - ez(t, Q.gather + 0.05, Q.gather + 1.15, 6.5, 0);
  }

  private place(k: number, p: THREE.Vector3, rot: THREE.Euler, s: number, c: number, l = 1) {
    const o = this.order[k];
    o.m.compose(p, new THREE.Quaternion().setFromEuler(rot), V(s, s, s));
    o.d = p.distanceToSquared(this.cam.position);
    o.c = c;
    o.l = l;
  }

  render(t: number) {
    const { fx } = this.post;
    const { tall } = this;
    const mu = this.covers.material.uniforms;
    this.camera(t);
    fx.time = t;
    fx.zoom = fx.rays = fx.flash = 0;
    fx.fade = ez(t, 0, 1.2, 0, 1);
    fx.bloom = 0.75;
    fx.ab = 0.7;
    fx.rayAt.set(0.5, 0.52);
    fx.zoomAt.set(0.5, 0.5);

    // ===== 1. Parda =====
    const act1 = t < Q.dive + 0.62;
    this.slats.visible = t < Q.boom + 1.5;
    this.back.visible = act1;
    this.back.material.uniforms.c1.value.set(1, 0.72, 0.2);
    this.back.material.uniforms.c2.value.set(0.5, 0.13, 0.01);
    if (this.slats.visible) {
      const m = new THREE.Matrix4();
      const crack = ez(t, Q.moment, Q.moment + 1.6, 0, 0.2, IO) + ez(t, Q.present, Q.boom - 0.3, 0, 0.42, IN) - ez(t, Q.boom - 0.3, Q.boom, 0, 0.42, IO);
      for (let i = 0; i < SLATS; i++) {
        const x = (i - (SLATS - 1) / 2) * 0.47;
        const ax = Math.abs(x);
        const ripple = 0.16 * Math.sin(t * 1.4 - ax * 0.8) * ez(t, 0.6, 3, 0, 1) * (0.25 + crack * 2.5);
        const go = ez(t, Q.boom + ax * 0.012, Q.boom + 0.75 + ax * 0.03, 0, 1);
        const near = Math.exp(-ax * 0.33);
        const rot = 0.03 + Math.max(0, crack * near * 2 + ripple * near) + go * (1.5 + rnd(i) * 2);
        const sx = Math.sign(x);
        m.makeRotationY(rot * (sx || 1));
        m.setPosition(x + sx * go * (7 + rnd(i) * 9), 0, go * (3 + rnd(i + 60) * 13));
        this.slats.setMatrixAt(i, m);
      }
      this.slats.instanceMatrix.needsUpdate = true;
    }
    const swell = ez(t, Q.present, Q.boom, 0, 1, IN);
    const bh = t < Q.boom ? 0 : Math.exp(-(t - Q.boom) * 2.6);
    this.back.material.uniforms.k.value = t < Q.boom ? ez(t, 1.2, Q.moment + 1.4, 0, 1.3, IO) + swell * 5 : 0.5 + bh * 2.2;
    this.back.material.uniforms.core.value = t < Q.boom ? 0.28 : 0.3 - bh * 0.12;
    if (act1) fx.rays = t < Q.boom ? 0.3 + 0.85 * swell : 0.25 + bh * 0.45;
    fx.flash += t >= Q.boom ? Math.exp(-(t - Q.boom) * 9) * 0.75 : 0;
    fx.ab += bh * 5;
    // Yuguruvchi yorug'lik ustunlar bo'ylab
const sl = (this.slats.material as THREE.ShaderMaterial).uniforms;
    sl.s1.value = mix(-14, 14, (t * 0.2 + 0.02) % 1);
    sl.s2.value = mix(15, -15, (t * 0.155 + 0.25) % 1);
    sl.on.value = ez(t, 0.2, 1.8, 0, 1);
    sl.warm.value = ez(t, Q.moment, Q.boom, 0.1, 1.2, IN) + bh * 2;

    // ===== 2. Logo =====
    const wallLogo = t >= Q.shelf;
    this.logo.visible = (t >= Q.boom && act1) || (wallLogo && t > Q.name - 0.12);
    this.wordM.visible = this.logo.visible;
    const T0 = wallLogo ? Q.name - 0.1 : Q.boom;
    const inn = ez(t, T0, T0 + 0.65, 0, 1, BACK);
    const wIn = ez(t, T0 + 0.12, T0 + 0.8, 0, 1);
    this.wordTex.repeat.set(1, 1);
    this.wordM.material.opacity = smooth(wIn);
    if (!wallLogo) {
      this.logo.position.set(0, 0.88, -2);
      this.logo.scale.setScalar(mix(0.35, 1, inn));
      this.logo.rotation.set(0, mix(-1.5, 0, ez(t, T0, T0 + 1, 0, 1)) + Math.sin((t - T0) * 1.6) * 0.1 * (1 - ez(t, Q.dive - 0.5, Q.dive, 0, 1)), 0);
      this.wordM.position.set(0, -1.65, -2 + mix(3, 0, wIn));
      this.wordM.scale.setScalar(tall ? 0.94 : 1);
    } else {
      const c = ez(t, Q.today - 0.5, Q.today + 0.5, 0, 1, IO);
      const s = tall ? 1.22 : 0.8;
      this.logo.position.set(0, WALL.y + (tall ? 1.95 : 1.72) - c * (tall ? 0 : 0.1), WALL.z + 1.6);
      this.logo.scale.setScalar(s * mix(0.3, 1, inn) * (1 + 0.025 * beat(t, Q.name)));
      this.logo.rotation.set(0, mix(1.6, 0, ez(t, T0, T0 + 0.9, 0, 1)) + Math.sin((t - T0) * 0.9) * 0.12, 0);
      this.wordM.position.set(0, this.logo.position.y - (tall ? 2.75 : 1.86), WALL.z + 1.6 + mix(2.5, 0, wIn));
      this.wordM.scale.setScalar(tall ? 0.86 : 0.64);
    }
    if (t > Q.dive - 0.35 && act1) {
      fx.zoom = ez(t, Q.dive - 0.35, Q.dive + 0.5, 0, 0.42, IN);
      fx.flash += ez(t, Q.dive + 0.3, Q.dive + 0.6, 0, 0.75, IN);
    }

    // ===== 3. Muqovalar tunneli → halqa =====
    const inTunnel = t > Q.dive && t < Q.press + 0.3;
    const inWall = t >= Q.shelf - 0.02;
    let n = 0;
    mu.sweep.value = -9;
    mu.tint.value.set(1, 1, 1);
    if (inTunnel) {
      if (!act1) {
        fx.zoom = ez(t, Q.dive + 0.62, Q.dive + 1.5, 0.34, 0);
        fx.flash += ez(t, Q.dive + 0.62, Q.dive + 1, 0.75, 0);
        fx.ab += ez(t, Q.dive + 0.62, Q.dive + 1.6, 6, 0);
      }
      const suck = (i: number) => ez(t, Q.tap - 0.75 + rnd(i) * 0.4, Q.tap - 0.05 + rnd(i) * 0.4, 0, 1, IN);
      const scr = V(tall ? 0 : PX, this.phoneY(t), PH.z + 0.05);
      for (let i = 0; i < 300; i++) {
        const lane = i % 14;
        const zz = -9 - Math.floor(i / 14) * 3.6 - (lane % 2) * 1.8;
        const an = (lane / 14) * Math.PI * 2 + zz * 0.035 + t * 0.12;
        const rad = 4.1 + rnd(i) * 1.7;
        const a = V(Math.cos(an) * rad, Math.sin(an) * rad * (tall ? 1.15 : 0.92), zz);
        const ra = new THREE.Euler(0, 0, 0).setFromVector3(V(Math.sin(an) * 0.9, -Math.cos(an) * 0.9, (rnd(i + 7) - 0.5) * 0.3));
        const g = ez(t, Q.gather - 0.55 + rnd(i + 31) * 0.5, Q.gather + 0.75 + rnd(i + 31) * 0.5, 0, 1, IO);
        // Halqalar: telefon atrofida uch orbita
        const o = i % 3;
        const on = (Math.floor(i / 3) / 32) * Math.PI * 2 + t * (o === 1 ? -0.55 : 0.5) + o;
        const or = (tall ? 1.75 : 2.05) + o * 0.22;
        const tl = (o - 1) * 0.5;
        const b = V(Math.cos(on) * or * Math.cos(tl), Math.cos(on) * or * Math.sin(tl) + Math.sin(on) * -0.35 + (o - 1) * 0.25, Math.sin(on) * or).add(V(scr.x, this.phoneY(Q.tap), PH.z));
        const p = a.lerp(b, g);
        const q = suck(i);
        p.lerp(scr, q);
        p.y += Math.sin(q * Math.PI) * (rnd(i + 3) - 0.3) * 2.2;
        const e = new THREE.Euler(ra.x * (1 - g), mix(ra.y, -on + Math.PI / 2, g) + q * 3, ra.z * (1 - g));
        const sc = mix(1.55, 0.56, g) * (1 - q * 0.97);
        // Halqalarga 96 ta muqova sig'adi, qolganlari yo'l-yo'lakay so'nadi
        const left = i < 96 ? 1 : 1 - g;
        if (q < 1 && left > 0.02) this.place(n++, p, e, sc * left, i % 24, 1);
      }
      const g = ez(t, Q.gather - 0.4, Q.gather + 0.9, 0, 1, IO);
      mu.focus.value = mix(9, 7.4, g);
      mu.ap.value = mix(9, 16, g);
      mu.fog.value = mix(0.05, 0.075, g);
      mu.sweep.value = mix(-3, 4, ((t - Q.dive) * 0.5) % 1);
    }
    for (const o of this.words) {
      const k = t - o.at;
      const last = o.at === Q.genre[3];
      const len = last ? 0.95 : (Q.genre[this.words.indexOf(o) + 1] - o.at) + 0.03;
      o.m.visible = !act1 && k > -0.1 && k < len;
      if (!o.m.visible) continue;
      // So'z kameradan oldinda paydo bo'ladi, turadi va kamera orqasiga uchib o'tadi.
      const dist = mix(15, 6.4, ez(t, o.at - 0.1, o.at + 0.16, 0, 1)) - ez(t, o.at + len - 0.3, o.at + len, 0, 5.8, IN) - k * 0.7;
      const f = V(0, 0, -1).applyQuaternion(this.cam.quaternion);
      o.m.position.copy(this.cam.position).addScaledVector(f, Math.max(0.06, dist)).add(V(o.x, o.y, 0));
      o.m.quaternion.copy(this.cam.quaternion);
      o.m.scale.setScalar(tall ? 0.52 : 0.92);
      o.m.material.opacity = ez(t, o.at - 0.1, o.at + 0.04, 0, 1) * clamp((dist - 0.3) / 1.2);
      fx.bloom += 0.5 * Math.exp(-Math.max(0, k) * 7);
    }

    // ===== 4. Telefon va musiqa maydoni =====
    const act4 = t > Q.gather - 0.1 && t < Q.whip;
    this.phone.visible = act4;
    const su = this.screen.uniforms;
    const tex = (this.phone.userData as { tex: THREE.Texture[] }).tex;
    const pr = t - Q.press;
    if (act4) {
      const y = this.phoneY(t);
      const near = ez(t, Q.tap - 0.25, Q.press - 0.2, 0, 1, IO);
      const pull = ez(t, Q.press + 0.05, Q.press + 1.3, 0, 1, IO);
      this.phone.position.set(tall ? 0 : PX, y, PH.z);
      this.phone.scale.setScalar(1);
      this.phone.rotation.set(0.04 * Math.sin(t), mix(mix(-0.42 + ez(t, Q.gather, Q.gather + 1.2, -3.4, 0), -0.03, near), (tall ? -0.12 : -0.3) + Math.sin(t * 0.8) * 0.06, pull), mix(0.03, -0.02, near));
      if (t < Q.press) {
        su.A.value = tex[1];
        su.B.value = tex[0];
        su.k.value = ez(t, Q.tap - 0.35, Q.tap + 0.45, 0, 1, IO);
        su.at.value.set(0.5, 0.5);
      } else {
        su.A.value = t < Q.mood[2] + 0.4 ? tex[0] : tex[2];
        su.B.value = t < Q.mood[2] + 0.4 ? tex[2] : tex[3];
        su.k.value = t < Q.mood[2] + 0.4 ? ez(t, Q.press + 0.12, Q.press + 1, 0, 1, IO) : ez(t, Q.whip - 0.75, Q.whip - 0.2, 0, 1, IO);
        su.at.value.set(0.5, t < Q.mood[2] + 0.4 ? 0.477 : 0.12);
      }
      if (t > Q.press - 0.3 && t < Q.press + 0.12) su.at.value.set(0.4955, 0.477);
      su.press.value = ez(t, Q.press - 0.14, Q.press, 0, 1, IO) - ez(t, Q.press, Q.press + 0.12, 0, 1);
      su.gl.value = mix(-0.4, 1.9, ((t - Q.gather) * 0.33) % 1);
      if (t > Q.press && t < Q.press + 1.6) fx.flash += Math.exp(-pr * 7) * 0.45;
      fx.ab += t > Q.press ? Math.exp(-pr * 4) * 4 : 0;
      fx.zoom += ez(t, Q.whip - 0.4, Q.whip, 0, 0.35, IN);
      fx.zoomAt.set(tall ? 0.5 : 0.55, 0.5);
    }
    const fld = t > Q.press - 0.05 && t < Q.shelf + 0.05;
    this.field.visible = fld;
    if (fld) {
      const f = this.field.material.uniforms;
      this.field.position.set(tall ? 0 : 0.6, tall ? -2.9 : -2.35, PH.z - 1.5);
      const M: [string, string][] = [
        ['#facc15', '#ea580c'],
        ['#38bdf8', '#1d4ed8'],
        ['#2dd4bf', '#0f766e'],
        ['#fb923c', '#e11d48'],
        ['#a3e635', '#3f6212'],
      ];
      const at = [Q.press, ...Q.mood, Q.whip];
      let i = 0;
      while (i < 4 && t >= at[i + 1]) i++;
      const k = ez(t, at[i], at[i] + 0.3, 0, 1);
      const p0 = M[Math.max(0, i - 1)];
      f.a.value.copy(col(p0[0])).lerp(col(M[i][0]), k);
      f.b.value.copy(col(p0[1])).lerp(col(M[i][1]), k);
      f.t.value = t * 1.15;
      this.back.visible = true;
      this.back.position.set(0, -1.2, PH.z - 19);
      const bu = this.back.material.uniforms;
      bu.c1.value.set(f.a.value.r, f.a.value.g, f.a.value.b);
      bu.c2.value.set(f.b.value.r, f.b.value.g, f.b.value.b).multiplyScalar(0.8);
      bu.core.value = 0.16;
      f.bt.value = beat(t, Q.press);
      f.amp.value = ez(t, Q.press, Q.press + 0.8, 0, 1) * (t > Q.whip ? 0.75 : 1);
      f.on.value = ez(t, Q.press, Q.press + 0.35, 0, 1) * (t > Q.whip ? 0.5 : 1);
      f.wave.value = (t - at[i]) * 15;
      bu.k.value = f.on.value * (0.34 + 0.12 * f.bt.value);
      fx.bloom += 0.25 * beat(t, Q.press);
    }

    // ===== 5. Javon =====
    this.shelf.visible = inWall;
    if (inWall) {
      const dim = 1 - 0.38 * ez(t, Q.tag - 0.3, Q.tag + 0.5, 0, 1, IO) - 0.4 * ez(t, Q.today - 0.4, Q.today + 0.6, 0, 1, IO);
      const COL = 37;
      const ROW = 12;
      const nc = this.niche();
      for (let i = 0; i < COL * ROW; i++) {
        const c = (i % COL) - (COL - 1) / 2;
        const r = Math.floor(i / COL) - 5;
        const an = c * STEP;
        const y = r * PITCH + 0.54;
        const x = Math.sin(an) * R;
        if (Math.abs(x) < nc.x + 0.35 && y > nc.bot && y < nc.top) continue;
        const dst = V(x, y, WALL.z + R - Math.cos(an) * R + 0.35);
        const dly = Math.hypot(c * 0.6, r) * 0.055 + rnd(i) * 0.12;
        const k = ez(t, Q.shelf - 0.35 + dly, Q.shelf + 0.45 + dly, 0, 1);
        const land = Math.max(0, t - (Q.shelf + 0.4 + dly));
        const src = V(x * 0.4 + (rnd(i + 5) - 0.5) * 9, y * 0.6 + (rnd(i + 8) - 0.5) * 7, WALL.z + 15 + rnd(i + 2) * 4);
        const p = src.lerp(dst, k);
        p.y += Math.sin(k * Math.PI) * 0.6 + 0.05 * beat(t, Q.name) * Math.sin(i * 2.4) * (1 - (1 - dim));
        const spin = (1 - k) * (rnd(i) - 0.5) * 7;
        this.place(n++, p, new THREE.Euler(spin * 0.6 - 0.06 * k, -an + spin, spin * 0.3), 1.04, ((c + 18) * 7 + (r + 5) * 11 + Math.floor(rnd(i) * 3)) % 24, dim * (0.86 + 0.5 * Math.exp(-land * 5)));
      }
      const far = this.cam.position.z - WALL.z;
      mu.focus.value = far;
      mu.ap.value = 8 + 40 * ez(t, Q.today - 0.4, Q.today + 0.8, 0, 1);
      mu.fog.value = 0.018;
      mu.sweep.value = t > Q.name ? mix(-3, 5, ((t - Q.name) * 0.3) % 1) : -9;
      const nm = t > Q.name ? Math.exp(-(t - Q.name) * 2.2) : 0;
      this.shelfMat.color.set('#facc15').multiplyScalar((0.5 + 0.35 * beat(t, Q.name) + nm * 1.6) * (0.35 + 0.65 * dim));
      fx.flash += (t > Q.name ? Math.exp(-(t - Q.name) * 8) * 0.4 : 0) + ez(t, Q.shelf, Q.shelf + 0.18, 0.5, 0);
      fx.zoom += ez(t, Q.shelf, Q.shelf + 0.45, 0.22, 0);
      fx.ab += nm * 3;
      fx.fade *= ez(t, Q.end - 0.55, Q.end - 0.05, 1, 0, IO);
      this.back.visible = true;
      this.back.position.set(0, tall ? 1 : 0.8, WALL.z - 0.4);
      this.back.material.uniforms.core.value = 0.42;
      this.back.material.uniforms.k.value = ez(t, Q.name - 0.1, Q.name + 0.1, 0, 0.55) + nm * 1.2 + 0.1 * beat(t, Q.name);
    } else if (act1) this.back.position.set(0, 0.6, -7);

    // Muqovalarni uzoqdan yaqinga tartiblab yozish (shaffof chekkalar to'g'ri qo'shiladi)
    this.covers.visible = n > 0;
    this.covers.count = n;
    if (n) {
      const s = this.order.slice(0, n).sort((a, b) => b.d - a.d);
      const ci = this.covers.geometry.getAttribute('ci') as THREE.InstancedBufferAttribute;
      const li = this.covers.geometry.getAttribute('li') as THREE.InstancedBufferAttribute;
      s.forEach((o, i) => {
        this.covers.setMatrixAt(i, o.m);
        ci.setX(i, o.c);
        li.setX(i, o.l);
      });
      this.covers.instanceMatrix.needsUpdate = ci.needsUpdate = li.needsUpdate = true;
    }

    // ===== Uchqun, chang, halqalar =====
    const hits: [number, THREE.Vector3, number][] = [
      [Q.boom, V(0, 0.88, -2.4), 13],
      [Q.press, V(tall ? 0 : PX, this.phoneY(Q.press), PH.z + 0.3), 7],
      [Q.name, V(0, 1.5, WALL.z + 1.3), 10],
    ];
    const hit = hits.filter((x) => t >= x[0]).pop();
    this.burst.visible = !!hit && t - hit[0] < 2.6 && !(hit[0] === Q.boom && !act1);
    this.rings.forEach((m, i) => {
      const k = hit ? ez(t, hit[0] + i * 0.1, hit[0] + 1 + i * 0.25, 0, 1) : 1;
      m.visible = !!hit && k < 0.99 && t >= hit[0] + i * 0.1 && !(hit[0] === Q.boom && !act1);
      if (hit && m.visible) {
        m.position.copy(hit[1]);
        m.scale.setScalar(0.6 + k * hit[2] * (1 + i * 0.25));
        m.material.uniforms.k.value = k;
      }
    });
    if (hit) {
      this.burst.position.copy(hit[1]);
      this.burst.scale.setScalar(hit[0] === Q.press ? 0.55 : 1);
      this.burst.material.uniforms.t.value = t - hit[0];
    }
    this.dust.position.copy(this.cam.position).add(V(0, 0, -6));
    this.dust.material.uniforms.t.value = t;
    this.dust.material.uniforms.on.value = ez(t, 0.4, 2.5, 0, 1) * (t < Q.boom ? 0.75 : 0.35);
    this.floor.visible = t < Q.boom + 0.5;
    this.floor.material.uniforms.o.value = 0.62;
    this.floor.material.uniforms.f.value = ez(t, Q.boom - 0.12, Q.boom + 0.12, 1, 0);
    this.floor.position.set(0, FLOOR, 8);
    this.post.render(this.scene, this.cam);
  }
}
export { BEAT };
