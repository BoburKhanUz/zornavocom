/** Blurhash'ni kichik RGBA pikselga ochish (woltapp algoritmi) — muqova ranglarini native'da shu orqali olamiz. */
const ABC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';
const num = (s: string) => [...s].reduce((v, c) => v * 83 + ABC.indexOf(c), 0);
const toLinear = (v: number) => {
  const x = v / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
const toSrgb = (v: number) => {
  const x = Math.min(1, Math.max(0, v));
  return Math.round((x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055) * 255);
};
const signedSq = (v: number) => Math.sign(v) * v * v;

export function blurhashPixels(hash: string, size = 12): number[] | null {
  if (hash.length < 6 || [...hash].some((c) => !ABC.includes(c))) return null;
  const flag = num(hash[0]!);
  const nx = (flag % 9) + 1;
  const ny = Math.floor(flag / 9) + 1;
  if (hash.length !== 4 + 2 * nx * ny) return null;
  const max = (num(hash[1]!) + 1) / 166;
  const comps: [number, number, number][] = [];
  for (let i = 0; i < nx * ny; i++) {
    if (i === 0) {
      const v = num(hash.slice(2, 6));
      comps.push([toLinear(v >> 16), toLinear((v >> 8) & 255), toLinear(v & 255)]);
    } else {
      const v = num(hash.slice(4 + i * 2, 6 + i * 2));
      const q = (n: number) => signedSq((n - 9) / 9) * max;
      comps.push([q(Math.floor(v / 361)), q(Math.floor(v / 19) % 19), q(v % 19)]);
    }
  }
  const out: number[] = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let r = 0,
        g = 0,
        b = 0;
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const k = Math.cos((Math.PI * x * i) / size) * Math.cos((Math.PI * y * j) / size);
          const c = comps[i + j * nx]!;
          r += c[0] * k;
          g += c[1] * k;
          b += c[2] * k;
        }
      out.push(toSrgb(r), toSrgb(g), toSrgb(b), 255);
    }
  return out;
}
