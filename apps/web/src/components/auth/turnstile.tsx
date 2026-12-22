'use client';

import { useEffect, useRef } from 'react';
import { getRuntimeConfig } from '@/lib/runtime-config';

declare global {
  interface Window {
    turnstile?: {
      render(el: HTMLElement, opts: Record<string, unknown>): string;
      remove(id: string): void;
      reset(id: string): void;
    };
  }
}

let scriptPromise: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    // CSP: 'strict-dynamic' — ishonchli (nonce'li) skript yaratgan skript ruxsat etiladi
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('turnstile load failed'));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

/** Cloudflare Turnstile vidjeti. API CAPTCHA_REQUIRED qaytarganda ko'rsatiladi. */
export function Turnstile({
  onToken,
  onError,
  action,
  locale,
}: {
  onToken(token: string): void;
  onError?(): void;
  action?: string;
  locale?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef({ onToken, onError });
  cb.current = { onToken, onError };

  useEffect(() => {
    let id: string | null = null;
    let cancelled = false;
    const siteKey = getRuntimeConfig().turnstileSiteKey;
    if (!siteKey) {
      cb.current.onError?.();
      return;
    }
    loadScript()
      .then(() => {
        if (cancelled || !ref.current || !window.turnstile) return;
        id = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          action,
          theme: 'dark',
          language: locale?.startsWith('uz') ? 'uz' : locale,
          callback: (token: string) => cb.current.onToken(token),
          'error-callback': () => cb.current.onError?.(),
          'expired-callback': () => id && window.turnstile?.reset(id),
        });
      })
      .catch(() => cb.current.onError?.());
    return () => {
      cancelled = true;
      if (id) window.turnstile?.remove(id);
    };
  }, [action, locale]);

  return <div ref={ref} className="flex min-h-[65px] justify-center" />;
}
