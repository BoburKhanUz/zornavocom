import * as THREE from 'three';
import { staticFile } from 'remotion';

export const img = (path: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => no(new Error(path));
    i.src = staticFile(path);
  });

export const canvasTex = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};
export const imgTex = (i: HTMLImageElement, w: number, h: number) => canvasTex(w, h, (c) => c.drawImage(i, 0, 0, w, h));

/** 6×4 atlas → qatlamli tekstura: mipmap'lar qo'shni muqovaga qon'amaydi, chuqurlik xiraligi mip orqali bepul. */
export const coverArray = (i: HTMLImageElement) => {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const data = new Uint8Array(S * S * 4 * 24);
  for (let k = 0; k < 24; k++) {
    g.drawImage(i, (k % 6) * S, Math.floor(k / 6) * S, S, S, 0, 0, S, S);
    data.set(g.getImageData(0, 0, S, S).data, k * S * S * 4);
  }
  const t = new THREE.DataArrayTexture(data, S, S, 24);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
};

/** Studiya chiroqlari: metall sirtlarda aks etadigan qorong'i xona va yorug' softbox'lar. */
export const studio = (gl: THREE.WebGLRenderer) => {
  const t = canvasTex(1024, 512, (c) => {
    c.fillStyle = '#050506';
    c.fillRect(0, 0, 1024, 512);
    const box = (x: number, y: number, w: number, h: number, col: string, b: number) => {
      c.filter = `blur(${b}px)`;
      c.fillStyle = col;
      c.fillRect(x, y, w, h);
    };
    box(90, 60, 60, 330, '#ffffff', 10);
    box(400, 30, 240, 50, '#fff7d6', 12);
    box(860, 90, 36, 300, '#facc15', 8);
    box(620, 160, 14, 220, '#ffffff', 4);
    box(250, 200, 24, 200, '#b45309', 10);
    box(0, 430, 1024, 82, '#140c04', 20);
  });
  t.mapping = THREE.EquirectangularReflectionMapping;
  const p = new THREE.PMREMGenerator(gl);
  const e = p.fromEquirectangular(t).texture;
  p.dispose();
  return e;
};
