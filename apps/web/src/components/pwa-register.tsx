'use client';

import { useEffect } from 'react';

/**
 * Service worker'ni ro'yxatdan o'tkazadi (faqat production build'da: devda HMR bilan to'qnashmasligi uchun).
 * SW faqat statik fayllarni keshlaydi — `public/sw.js`.
 */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    const register = () =>
      void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }, []);
  return null;
}
