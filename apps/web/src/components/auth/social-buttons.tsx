'use client';

import type { AppleLogin, TelegramLogin } from '@zornavo/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import type { AuthSession } from '@/lib/api/schemas';
import { getRuntimeConfig } from '@/lib/runtime-config';

/**
 * Tashqi kirish provayderlari: Google Identity Services, Sign in with Apple JS, Telegram Login Widget.
 * Skriptlar faqat tugma ko'rinadigan bo'lganda yuklanadi (CSP: 'strict-dynamic' — ishonchli bundle yaratgan
 * skript elementlari ruxsat etilgan). Provayder sozlanmagan bo'lsa tugma ko'rsatilmaydi.
 */

type Done = (session: AuthSession) => void;
type Fail = (error: unknown) => void;

interface GoogleId {
  accounts: {
    id: {
      initialize(o: {
        client_id: string;
        callback(r: { credential?: string }): void;
        ux_mode?: 'popup';
        nonce?: string;
        use_fedcm_for_prompt?: boolean;
      }): void;
      renderButton(el: HTMLElement, o: Record<string, unknown>): void;
    };
  };
}
interface AppleIdAuth {
  auth: {
    init(o: {
      clientId: string;
      scope: string;
      redirectURI: string;
      usePopup: boolean;
      nonce: string;
      state: string;
    }): void;
    signIn(): Promise<{
      authorization: { id_token: string; state?: string };
      user?: { name?: { firstName?: string; lastName?: string } };
    }>;
  };
}
type ProviderWindow = Window & {
  google?: GoogleId;
  AppleID?: AppleIdAuth;
  __zvTelegramAuth?: (u: TelegramLogin) => void;
};

const scripts = new Map<string, Promise<void>>();
function loadScript(src: string): Promise<void> {
  let p = scripts.get(src);
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src;
      el.async = true;
      el.onload = () => resolve();
      el.onerror = () => {
        scripts.delete(src);
        reject(new Error(`script ${src}`));
      };
      document.head.appendChild(el);
    });
    scripts.set(src, p);
  }
  return p;
}

const randomNonce = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
};

/** Demo rejim: haqiqiy provayder o'rniga mock API (production build'ga kirmaydi). */
const mockMode = () => process.env.ZORNAVO_MOCKS_COMPILED === 'true' && getRuntimeConfig().useMocks;

export function ProviderButton({
  onClick,
  children,
  icon,
  busy,
}: {
  onClick(): void;
  children: ReactNode;
  icon: ReactNode;
  busy?: boolean;
}) {
  return (
    <Button
      variant="outline"
      size="lg"
      className="w-full justify-center gap-3"
      onClick={onClick}
      loading={busy}
    >
      {!busy && icon}
      <span>{children}</span>
    </Button>
  );
}

export const GoogleIcon = (
  <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
    <path
      fill="#4285F4"
      d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2-1.9 3.3-4.7 3.3-8Z"
    />
    <path
      fill="#34A853"
      d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.9A11 11 0 0 0 12 23Z"
    />
    <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7H2.1a11 11 0 0 0 0 10l3.7-2.9Z" />
    <path
      fill="#EA4335"
      d="M12 5.4c1.6 0 3.1.6 4.2 1.6l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4Z"
    />
  </svg>
);
export const TelegramIcon = (
  <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
    <circle cx="12" cy="12" r="11" fill="#29A9EB" />
    <path
      fill="#fff"
      d="m5.4 11.6 11.3-4.4c.5-.2 1 .1.8 1l-1.9 9c-.1.6-.5.8-1 .5l-2.9-2.1-1.4 1.4c-.2.2-.3.3-.6.3l.2-3 5.4-4.9c.2-.2 0-.3-.3-.1l-6.7 4.2-2.9-.9c-.6-.2-.6-.6.1-.9Z"
    />
  </svg>
);
export const AppleIcon = (
  <svg viewBox="0 0 24 24" className="size-5" aria-hidden fill="currentColor">
    <path d="M16.4 12.6c0-2.4 2-3.6 2.1-3.6a4.6 4.6 0 0 0-3.6-2c-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.3-.8a4.9 4.9 0 0 0-4.1 2.5c-1.8 3.1-.5 7.6 1.3 10.1.8 1.2 1.8 2.6 3.1 2.5 1.2 0 1.7-.8 3.2-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.5a10 10 0 0 0 1.4-2.8 4.3 4.3 0 0 1-2.5-4.3ZM14 5.4A4.3 4.3 0 0 0 15 2.2a4.4 4.4 0 0 0-2.9 1.5 4.1 4.1 0 0 0-1 3.1A3.7 3.7 0 0 0 14 5.4Z" />
  </svg>
);

/**
 * Provayder tugmalari "credential" darajasida: tugma provayderdan xom ma'lumotni (Google ID token, Apple
 * identityToken, Telegram imzolangan ma'lumot) oladi va `onCredential`ga beradi. Kirish ham, Sozlamalardagi
 * bog'lash/qayta tasdiqlash ham shu tugmalardan foydalanadi (bir xil integratsiya).
 */
export function GoogleCredentialButton({
  onCredential,
  onError,
  label,
  busy,
  text = 'continue_with',
}: {
  onCredential(idToken: string): void;
  onError: Fail;
  label: string;
  busy?: boolean;
  text?: 'continue_with' | 'signin_with' | 'signin';
}) {
  const locale = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  const clientId = getRuntimeConfig().googleClientId;
  const callbacks = useRef({ onCredential, onError });
  callbacks.current = { onCredential, onError };

  useEffect(() => {
    if (mockMode() || !clientId) return;
    let cancelled = false;
    loadScript('https://accounts.google.com/gsi/client')
      .then(() => {
        const g = (window as ProviderWindow).google;
        if (cancelled || !g || !ref.current) return;
        g.accounts.id.initialize({
          client_id: clientId,
          ux_mode: 'popup',
          use_fedcm_for_prompt: true,
          callback: ({ credential }) => {
            if (credential) callbacks.current.onCredential(credential);
          },
        });
        g.accounts.id.renderButton(ref.current, {
          type: 'standard',
          theme: 'filled_black',
          size: 'large',
          shape: 'pill',
          text,
          logo_alignment: 'center',
          width: Math.min(400, ref.current.offsetWidth || 400),
          locale: locale.startsWith('uz') ? 'uz' : locale,
        });
      })
      .catch((e: unknown) => callbacks.current.onError(e));
    return () => {
      cancelled = true;
    };
  }, [clientId, locale, text]);

  if (mockMode()) {
    return (
      <ProviderButton
        icon={GoogleIcon}
        busy={busy}
        onClick={() => onCredential('mock-google-id-token')}
      >
        {label}
      </ProviderButton>
    );
  }
  if (!clientId) return null;
  return (
    <div
      className="relative flex h-11 w-full items-center justify-center"
      aria-busy={busy || undefined}
    >
      <div ref={ref} className="flex w-full justify-center" data-testid="google-signin" />
    </div>
  );
}

export function AppleCredentialButton({
  onCredential,
  onError,
  label,
  busy,
}: {
  onCredential(body: AppleLogin): void;
  onError: Fail;
  label: string;
  busy?: boolean;
}) {
  const [opening, setOpening] = useState(false);
  const clientId = getRuntimeConfig().appleClientId;
  if (!mockMode() && !clientId) return null;

  const start = async () => {
    if (mockMode()) {
      onCredential({ identityToken: 'mock-apple-identity-token-000000' });
      return;
    }
    setOpening(true);
    try {
      await loadScript(
        'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js',
      );
      const apple = (window as ProviderWindow).AppleID;
      if (!apple) throw new Error('AppleID');
      const nonce = randomNonce();
      const state = randomNonce();
      apple.auth.init({
        clientId,
        scope: 'name email',
        redirectURI: `${window.location.origin}/login`,
        usePopup: true,
        nonce,
        state,
      });
      const r = await apple.auth.signIn();
      if (r.authorization.state !== undefined && r.authorization.state !== state)
        throw new Error('state');
      const body: AppleLogin = { identityToken: r.authorization.id_token, nonce };
      const name = r.user?.name;
      if (name)
        body.fullName = { givenName: name.firstName ?? null, familyName: name.lastName ?? null };
      onCredential(body);
    } catch (e) {
      // Foydalanuvchi oynani yopgan bo'lsa (`popup_closed_by_user`) — xato ko'rsatilmaydi.
      if (!(e && typeof e === 'object' && 'error' in e)) onError(e);
    } finally {
      setOpening(false);
    }
  };
  return (
    <ProviderButton icon={AppleIcon} busy={busy || opening} onClick={() => void start()}>
      {label}
    </ProviderButton>
  );
}

export function TelegramCredentialButton({
  onCredential,
  label,
  busy,
}: {
  onCredential(data: TelegramLogin): void;
  label: string;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const bot = getRuntimeConfig().telegramBotName;
  const callbacks = useRef({ onCredential });
  callbacks.current = { onCredential };

  useEffect(() => {
    const el = ref.current;
    if (mockMode() || !bot || !el) return;
    (window as ProviderWindow).__zvTelegramAuth = (user) => callbacks.current.onCredential(user);
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-widget.js?22';
    script.async = true;
    script.dataset.telegramLogin = bot;
    script.dataset.size = 'large';
    script.dataset.radius = '20';
    script.dataset.userpic = 'false';
    script.dataset.onauth = '__zvTelegramAuth(user)';
    el.replaceChildren(script);
    return () => {
      el.replaceChildren();
      delete (window as ProviderWindow).__zvTelegramAuth;
    };
  }, [bot]);

  if (mockMode()) {
    return (
      <ProviderButton
        icon={TelegramIcon}
        busy={busy}
        onClick={() =>
          onCredential({
            id: 1,
            first_name: 'Telegram',
            username: 'zornavo_demo',
            auth_date: Math.floor(Date.now() / 1000),
            hash: 'mock',
          })
        }
      >
        {label}
      </ProviderButton>
    );
  }
  if (!bot) return null;
  return (
    <div
      ref={ref}
      className="flex h-11 w-full items-center justify-center"
      aria-busy={busy || undefined}
      aria-label={label}
    />
  );
}

/** Credential → kirish so'rovi (busy holati bilan). */
function useSubmit<C>(submit: (c: C) => Promise<AuthSession>, onDone: Done, onError: Fail) {
  const [busy, setBusy] = useState(false);
  const run = (c: C) => {
    setBusy(true);
    submit(c)
      .then(onDone, onError)
      .finally(() => setBusy(false));
  };
  return { busy, run };
}

function GoogleSignIn({ onDone, onError }: { onDone: Done; onError: Fail }) {
  const t = useTranslations('auth');
  const { busy, run } = useSubmit(
    (idToken: string) => api.auth.google({ idToken }),
    onDone,
    onError,
  );
  return (
    <GoogleCredentialButton label={t('google')} busy={busy} onCredential={run} onError={onError} />
  );
}

function AppleSignIn({ onDone, onError }: { onDone: Done; onError: Fail }) {
  const t = useTranslations('auth');
  const { busy, run } = useSubmit((body: AppleLogin) => api.auth.apple(body), onDone, onError);
  return (
    <AppleCredentialButton label={t('apple')} busy={busy} onCredential={run} onError={onError} />
  );
}

/** Qaysi provayderlar ko'rsatiladi (sozlangan yoki demo rejim). */
export function availableProviders() {
  const c = getRuntimeConfig();
  const m = mockMode();
  return {
    google: m || Boolean(c.googleClientId),
    apple: m || Boolean(c.appleClientId),
    telegram: m || Boolean(c.telegramBotName),
  };
}

/** Provayderlar bloki. Hech biri sozlanmagan bo'lsa `null` (ajratgich ham ko'rsatilmaydi). */
export function SocialButtons({
  onDone,
  onError,
  onTelegram,
  divider,
}: {
  onDone: Done;
  onError: Fail;
  /** Telegram bot orqali kirish (bot sozlanmagan bo'lsa berilmaydi — tugma chiqmaydi). */
  onTelegram?: () => Promise<void>;
  divider: ReactNode;
}) {
  const t = useTranslations('auth');
  const [opening, setOpening] = useState(false);
  const c = getRuntimeConfig();
  if (!mockMode() && !c.googleClientId && !c.appleClientId && !onTelegram) return null;
  return (
    <>
      {divider}
      <div className="space-y-2.5">
        {onTelegram && (
          <ProviderButton
            icon={TelegramIcon}
            busy={opening}
            onClick={() => {
              setOpening(true);
              onTelegram()
                .catch(onError)
                .finally(() => setOpening(false));
            }}
          >
            {t('telegram')}
          </ProviderButton>
        )}
        <GoogleSignIn onDone={onDone} onError={onError} />
        <AppleSignIn onDone={onDone} onError={onError} />
      </div>
    </>
  );
}
