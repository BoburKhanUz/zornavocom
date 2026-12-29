import { backdropColor, dominantColors, hexToRgb, waveStrandColors } from '@zornavo/brand';
import { Image } from 'expo-image';
import { blurhashPixels } from '@/lib/blurhash';
import { getCoverColor } from '@/lib/coverColor';
import { loadCoverPalette, smallCover } from '@/lib/coverPalette';

jest.mock('expo-image', () => ({ Image: { generateBlurhashAsync: jest.fn() } }));
const gen = Image.generateBlurhashAsync as jest.Mock;

describe('blurhash → piksel', () => {
  it("1×1 bo'lakli hash bitta tekis rang beradi", () => {
    // 'TI:j' = DC 0xff0000 (83 lik sanoqda)
    const px = blurhashPixels('00TI:j', 2)!;
    expect(px).toHaveLength(16);
    expect(px.slice(0, 4)).toEqual([255, 0, 0, 255]);
  });
  it('namuna hash (4×3) yaroqli, buzuq hash — null', () => {
    const px = blurhashPixels('LEHV6nWB2yk8pyo0adR*.7kCMdnj')!;
    expect(px).toHaveLength(12 * 12 * 4);
    expect(px.every((v) => v >= 0 && v <= 255)).toBe(true);
    expect(blurhashPixels('LEHV6nWB2yk8')).toBeNull();
    expect(blurhashPixels('"')).toBeNull();
  });
});

describe('muqova palitrasi (native)', () => {
  const url = (n: string) => `https://cdn.zornavo.com/img/cover/${n}/display.jpg`;
  beforeEach(() => gen.mockReset());

  it('kichik nusxadan olinadi, bir marta hisoblanadi va fon rangi yangilanadi', async () => {
    gen.mockResolvedValue('00TI:j');
    const [a, b] = await Promise.all([loadCoverPalette(url('a')), loadCoverPalette(url('a'))]);
    expect(gen).toHaveBeenCalledTimes(1);
    expect(gen.mock.calls[0]![0]).toBe('https://cdn.zornavo.com/img/cover/a/300.webp');
    expect(a).toEqual([[1, 0, 0]]);
    expect(b).toBe(a);
    expect(hexToRgb(getCoverColor(url('a')))[1]).toBe(0);
  });
  it("kichik nusxa bo'lmasa — asl rasm; ikkalasi ham bo'lmasa — null va keyin qayta urinadi", async () => {
    gen.mockRejectedValueOnce(new Error('404')).mockResolvedValueOnce('00TI:j');
    expect(await loadCoverPalette(url('b'))).toHaveLength(1);
    expect(gen).toHaveBeenLastCalledWith(url('b'), [6, 6]);
    gen.mockReset().mockRejectedValue(new Error('offline'));
    expect(await loadCoverPalette(url('c'))).toBeNull();
    gen.mockReset().mockResolvedValue('00TI:j');
    expect(await loadCoverPalette(url('c'))).toHaveLength(1);
  });
  it("boshqa ko'rinishdagi manzil o'zgarmaydi", () => {
    expect(smallCover('file:///a.jpg')).toBe('file:///a.jpg');
  });
});

describe("to'lqin chiziqlari ranglari", () => {
  const distinct = (c: string[]) => new Set(c).size === 3;
  it('birinchisi doim oltin, uchalasi har xil', () => {
    for (const cover of [
      null,
      [[1, 0, 0]],
      [hexToRgb('#facc15')],
      [hexToRgb('#1d4ed8'), hexToRgb('#1e40af')],
      [[0.5, 0.5, 0.5]],
    ] as Parameters<typeof waveStrandColors>[0][]) {
      const c = waveStrandColors(cover);
      expect(c[0]).toBe('#facc15');
      expect(distinct(c)).toBe(true);
      for (const x of c) expect(x).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
  it("qizg'ish muqovaga yashil chiziq tushmaydi", () => {
    for (const x of waveStrandColors([hexToRgb('#b45309'), hexToRgb('#9f1239')]).slice(1)) {
      const [r, g] = hexToRgb(x);
      expect(r).toBeGreaterThan(g);
    }
  });
  it("oq-qora muqovada standart ranglar, yorug' muqovada fon to'qlashadi", () => {
    expect(waveStrandColors([[0.6, 0.6, 0.6]])).toEqual(waveStrandColors(null));
    expect(hexToRgb(backdropColor([1, 1, 0.9]))[0]).toBeLessThan(0.6);
    expect(backdropColor([0.1, 0.1, 0.3])).toBe('#1a1a4d');
    expect(dominantColors([255, 0, 0, 255])).toEqual([[1, 0, 0]]);
  });
});
