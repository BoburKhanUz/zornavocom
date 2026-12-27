'use client';

import { useCallback, useEffect, useRef } from 'react';

/** Qancha kadr davomida langar tiklanadi (server qayta render + kech yuklangan bo'limlar). */
const RESTORE_FRAMES = 45;

export interface ScrollAnchorEnv {
  scrollY(): number;
  scrollTo(y: number): void;
  raf(cb: () => void): number;
  cancelRaf(id: number): void;
}

const browserEnv: ScrollAnchorEnv = {
  scrollY: () => window.scrollY,
  scrollTo: (y) => window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior }),
  raf: (cb) => requestAnimationFrame(cb),
  cancelRaf: (id) => cancelAnimationFrame(id),
};

/**
 * Langarli scroll: `capture(el)` bosilgan element ekrandagi o'rnini eslab qoladi, `restore()` (masalan til almashib
 * sahifa qayta render bo'lgach) uni yana o'sha joyga qaytaradi — yuqoridagi matnlar uzunligi o'zgarsa ham, sahifa
 * vaqtincha qisqarib brauzer scrollni tepaga tashlasa ham. Foydalanuvchi o'zi scroll qilsa tiklash to'xtaydi.
 */
export function createScrollAnchor(env: ScrollAnchorEnv = browserEnv) {
  let anchor: { el: Element; top: number; y: number } | null = null;
  let frame: number | null = null;
  let lastSetY: number | null = null;
  const stop = () => {
    if (frame !== null) env.cancelRaf(frame);
    frame = null;
  };
  const apply = () => {
    if (!anchor) return;
    const target = anchor.el.isConnected
      ? env.scrollY() + anchor.el.getBoundingClientRect().top - anchor.top
      : anchor.y;
    if (Math.abs(target - env.scrollY()) >= 1) env.scrollTo(target);
    lastSetY = env.scrollY();
  };
  return {
    capture(el: Element) {
      stop();
      anchor = { el, top: el.getBoundingClientRect().top, y: env.scrollY() };
      lastSetY = anchor.y;
    },
    restore() {
      if (!anchor) return;
      stop();
      let n = 0;
      const tick = () => {
        // Foydalanuvchi scroll qildi (biz qo'ygan joydan sezilarli farq) — aralashmaymiz.
        if (lastSetY !== null && Math.abs(env.scrollY() - lastSetY) > 48 && env.scrollY() > 0) {
          anchor = null;
          frame = null;
          return;
        }
        apply();
        frame = ++n < RESTORE_FRAMES ? env.raf(tick) : null;
        if (frame === null) anchor = null;
      };
      tick();
    },
    dispose: stop,
  };
}

/** React: `capture` — o'zgarish oldidan, `deps` o'zgargach (render tugagach) avtomatik tiklanadi. */
export function useScrollAnchor(deps: readonly unknown[]) {
  const ref = useRef<ReturnType<typeof createScrollAnchor> | null>(null);
  ref.current ??= createScrollAnchor();
  useEffect(() => {
    ref.current?.restore();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tiklash faqat berilgan qiymatlar o'zgarganda
  }, deps);
  useEffect(() => () => ref.current?.dispose(), []);
  return useCallback((el: Element) => ref.current?.capture(el), []);
}
