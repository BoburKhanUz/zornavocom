import { describe, expect, it } from 'vitest';
import { createScrollAnchor, type ScrollAnchorEnv } from './use-scroll-anchor';

/** Soxta sahifa: element hujjatdagi o'rni `docTop`, ekrandagi o'rni = docTop - scrollY. */
function fakePage(scrollY: number, docTop: number) {
  const s = { y: scrollY, docTop, frames: [] as (() => void)[] };
  const el = {
    isConnected: true,
    getBoundingClientRect: () => ({ top: s.docTop - s.y }),
  } as unknown as Element;
  const env: ScrollAnchorEnv = {
    scrollY: () => s.y,
    scrollTo: (y) => (s.y = Math.max(0, y)),
    raf: (cb) => s.frames.push(cb),
    cancelRaf: () => undefined,
  };
  const flush = (n = 40) => {
    for (let i = 0; i < n && s.frames.length; i++) s.frames.shift()!();
  };
  return { s, el, env, flush };
}

describe('scroll langari (sozlamalar → til almashtirish)', () => {
  it('qayta render scrollni tepaga tashlasa — bosilgan tugma oʻz joyiga qaytadi', () => {
    const p = fakePage(677, 1000);
    const a = createScrollAnchor(p.env);
    a.capture(p.el); // ekranda 323 px da
    p.s.y = 0; // sahifa vaqtincha qisqardi → brauzer scrollni 0 ga tushirdi
    a.restore();
    p.flush();
    expect(p.s.docTop - p.s.y).toBe(323);
    expect(p.s.y).toBe(677);
  });

  it('yuqoridagi matn uzunligi oʻzgarsa ham (element 16 px yuqoriladi) tugma siljimaydi', () => {
    const p = fakePage(677, 1000);
    const a = createScrollAnchor(p.env);
    a.capture(p.el);
    p.s.docTop = 984;
    a.restore();
    p.flush();
    expect(p.s.docTop - p.s.y).toBe(323);
  });

  it('kech yuklangan boʻlim keyingi kadrlarda ham hisobga olinadi; foydalanuvchi scroll qilsa toʻxtaydi', () => {
    const p = fakePage(500, 800);
    const a = createScrollAnchor(p.env);
    a.capture(p.el);
    a.restore();
    p.s.docTop = 900; // bir kadrdan keyin yuqorida bo'lim kengaydi
    p.flush(3);
    expect(p.s.docTop - p.s.y).toBe(300);
    p.s.y = 100; // foydalanuvchi o'zi scroll qildi
    p.flush();
    expect(p.s.y).toBe(100);
  });
});
