'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/provider';

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          theme?: string;
          language?: string;
          callback: (token: string) => void;
          'error-callback'?: () => void;
          'expired-callback'?: () => void;
        },
      ) => string;
      remove: (id: string) => void;
    };
  }
}

const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/**
 * Cloudflare Turnstile. Skript dinamik yuklanadi — CSP'dagi 'strict-dynamic' nonce'li bundle yaratgan skriptga ruxsat beradi.
 * Sayt kaliti berilmasa (yoki API talab qilmasa) hech narsa ko'rsatmaydi.
 */
export function Turnstile({
  siteKey,
  onToken,
}: {
  siteKey: string;
  onToken: (token: string | null) => void;
}) {
  const { t, locale } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!siteKey || !ref.current) return;
    let widgetId: string | null = null;
    const render = () => {
      if (!window.turnstile || !ref.current) return;
      widgetId = window.turnstile.render(ref.current, {
        sitekey: siteKey,
        theme: 'dark',
        language: locale === 'en' ? 'en' : locale === 'ru' ? 'ru' : 'uz',
        callback: (tok) => onToken(tok),
        'error-callback': () => {
          setFailed(true);
          onToken(null);
        },
        'expired-callback': () => onToken(null),
      });
    };
    if (window.turnstile) render();
    else {
      let s = document.querySelector<HTMLScriptElement>(`script[src="${SRC}"]`);
      if (!s) {
        s = document.createElement('script');
        s.src = SRC;
        s.async = true;
        document.head.appendChild(s);
      }
      s.addEventListener('load', render);
      s.addEventListener('error', () => setFailed(true));
    }
    return () => {
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    };
  }, [siteKey, locale, onToken]);
  if (!siteKey) return null;
  return (
    <div className="min-h-[65px]" aria-label={t('auth.turnstile')}>
      <div ref={ref} />
      {failed && <p className="text-xs text-red-400">{t('auth.turnstileFailed')}</p>}
    </div>
  );
}
