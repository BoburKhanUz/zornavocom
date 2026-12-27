import * as THREE from 'three';

const VS = 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const quad = (fs: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: `varying vec2 v; ${fs}`, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
const u = (value: unknown) => ({ value });

/** Yorug'lik zanjiri: sahna → yorqin joylar → ikki pog'onali porlash + hajmli nurlar → yakuniy "obyektiv". */
export class Post {
  fx = { zoom: 0, zoomAt: new THREE.Vector2(0.5, 0.5), rays: 0, rayAt: new THREE.Vector2(0.5, 0.5), bloom: 0.8, flash: 0, fade: 1, ab: 0.6, time: 0, vig: 1 };
  private scene: THREE.WebGLRenderTarget;
  private rt: THREE.WebGLRenderTarget[] = [];
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private world = new THREE.Scene();
  private bright = quad(
    `uniform sampler2D a; uniform vec2 px;
     void main(){ vec3 c = vec3(0.);
       for(int i=0;i<4;i++){ vec2 o = vec2(float(i%2)*2.-1., float(i/2)*2.-1.); c += min(texture2D(a, v + o*px).rgb, vec3(6.)); }
       c *= .25; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(.72, 1.5, l), 1.); }`,
    { a: u(null), px: u(new THREE.Vector2()) },
  );
  private blur = quad(
    `uniform sampler2D a; uniform vec2 d;
     void main(){ vec3 c = texture2D(a, v).rgb * .1964;
       c += (texture2D(a, v + d*1.41).rgb + texture2D(a, v - d*1.41).rgb) * .2969;
       c += (texture2D(a, v + d*3.29).rgb + texture2D(a, v - d*3.29).rgb) * .0945;
       c += (texture2D(a, v + d*5.18).rgb + texture2D(a, v - d*5.18).rgb) * .0104;
       gl_FragColor = vec4(c, 1.); }`,
    { a: u(null), d: u(new THREE.Vector2()) },
  );
  private shaft = quad(
    `uniform sampler2D a; uniform vec2 at;
     float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
     void main(){ vec2 d = (at - v) / 34.; vec2 p = v + d * h(gl_FragCoord.xy); vec3 c = vec3(0.); float w = 1.;
       for(int i=0;i<30;i++){ c += texture2D(a, p).rgb * w; w *= .945; p += d; }
       gl_FragColor = vec4(c / 13., 1.); }`,
    { a: u(null), at: u(new THREE.Vector2()) },
  );
  private out = quad(
    `uniform sampler2D a, b1, b2, r; uniform float zoom, rays, bloom, flash, fade, ab, vig, asp; uniform vec2 at;
     vec3 smp(vec2 p){ vec2 q = (p - .5) * ab * .0022 * dot(p-.5, p-.5) * 4.; return vec3(texture2D(a, p + q).r, texture2D(a, p).g, texture2D(a, p - q).b); }
     float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
     vec3 sh(vec3 c){ return mix(c, .78 + .22 * (1. - exp(-(c - .78) / .3)), step(.78, c)); }
     void main(){ vec3 c;
       if (zoom > .002) { c = vec3(0.); float j = h(gl_FragCoord.xy); for(int i=0;i<14;i++) c += smp(mix(v, at, zoom * (float(i) + j) / 14.)); c /= 14.; } else c = smp(v);
       c += (texture2D(b1, v).rgb * .55 + texture2D(b2, v).rgb * .8) * bloom + texture2D(r, v).rgb * rays;
       vec2 q = (v - .5) * vec2(asp, 1.) / max(1., asp); c *= mix(1., 1. - .75 * smoothstep(.12, .62, dot(q, q) * 1.6), vig);
       c += vec3(1.5, 1.08, .62) * flash;
       c = sh(c * fade);
       c = mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1./2.4)) - .055, step(.0031308, c));
       gl_FragColor = vec4(c + (h(gl_FragCoord.xy * .37 + 3.) - .5) / 200., 1.); }`,
    { a: u(null), b1: u(null), b2: u(null), r: u(null), zoom: u(0), rays: u(0), bloom: u(0), flash: u(0), fade: u(1), ab: u(0), vig: u(1), asp: u(1), at: u(new THREE.Vector2()) },
  );

  constructor(private gl: THREE.WebGLRenderer, private w: number, private h: number) {
    const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.scene = new THREE.WebGLRenderTarget(w, h, { ...o, depthBuffer: true, samples: 4 });
    for (const k of [4, 4, 12, 12, 4]) this.rt.push(new THREE.WebGLRenderTarget(Math.round(w / k), Math.round(h / k), o));
    this.world.add(this.mesh);
  }
  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.mesh.material = m;
    this.gl.setRenderTarget(to);
    this.gl.render(this.world, this.cam);
  }
  private gauss(src: THREE.Texture, tmp: THREE.WebGLRenderTarget, dst: THREE.WebGLRenderTarget, s: number) {
    this.blur.uniforms.a.value = src;
    this.blur.uniforms.d.value.set(s / dst.width, 0);
    this.pass(this.blur, tmp);
    this.blur.uniforms.a.value = tmp.texture;
    this.blur.uniforms.d.value.set(0, s / dst.height);
    this.pass(this.blur, dst);
  }
  render(scene: THREE.Scene, cam: THREE.Camera) {
    const [A, B, D, E, R] = this.rt;
    const { fx } = this;
    this.gl.setRenderTarget(this.scene);
    this.gl.clear();
    this.gl.render(scene, cam);
    this.bright.uniforms.a.value = this.scene.texture;
    this.bright.uniforms.px.value.set(1 / this.w, 1 / this.h);
    this.pass(this.bright, A);
    if (fx.rays > 0.001) {
      this.shaft.uniforms.a.value = A.texture;
      this.shaft.uniforms.at.value.copy(fx.rayAt);
      this.pass(this.shaft, R);
    }
    this.gauss(A.texture, B, A, 1);
    this.gauss(A.texture, D, E, 1.6);
    this.gauss(E.texture, D, E, 2.4);
    const o = this.out.uniforms;
    o.a.value = this.scene.texture;
    o.b1.value = A.texture;
    o.b2.value = E.texture;
    o.r.value = R.texture;
    for (const k of ['zoom', 'rays', 'bloom', 'flash', 'fade', 'ab', 'vig'] as const) o[k].value = fx[k];
    o.at.value.copy(fx.zoomAt);
    o.asp.value = this.w / this.h;
    this.pass(this.out, null);
  }
}
