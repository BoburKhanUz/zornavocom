'use client';

import { passwordResetSchema } from '@zornavo/shared';
import { CheckCircle2, Eye, EyeOff, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { useErrorMessage } from '@/components/auth/error-message';
import { Toaster } from '@/components/layout/toaster';
import { Button, buttonClass } from '@/components/ui/button';
import { Logo } from '@/components/ui/logo';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils/cn';
import { tokenFromHash } from '@/lib/utils/email-token';

export type EmailActionKind = 'verify' | 'reset' | 'change';

type State =
  | { kind: 'working' }
  | { kind: 'done'; email?: string }
  | { kind: 'error'; message: string }
  | { kind: 'form' };

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+var(--safe-top))] sm:px-10">
      <Link href="/" aria-label="ZoʻrNavo" className="self-start">
        <Logo compact />
      </Link>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
        {children}
      </main>
      <Toaster />
    </div>
  );
}

function Result({
  ok,
  title,
  body,
  action,
}: {
  ok: boolean;
  title: string;
  body?: string;
  action: React.ReactNode;
}) {
  return (
    <div className="space-y-5 text-center" role="status" aria-live="polite">
      {ok ? (
        <CheckCircle2 className="mx-auto size-14 text-accent" aria-hidden />
      ) : (
        <XCircle className="mx-auto size-14 text-danger" aria-hidden />
      )}
      <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h1>
      {body && <p className="text-fg-2">{body}</p>}
      {action}
    </div>
  );
}

/**
 * Emaildagi havolalar: `/verify-email`, `/reset-password`, `/confirm-email`.
 * SEC2-N07: token URL fragmentida (`#token=`) — serverga va `Referer`ga tushmaydi; klientda o'qiladi.
 * Eski `?token=` havolalar (bir reliz davomida) `queryToken` orqali qabul qilinadi.
 * Token faqat POST so'rov tanasida yuboriladi; sahifa yuklanishi bilan URL'dan tozalanadi (tarix/Referer'ga tushmasin).
 */
export function EmailActionView({
  kind,
  token: queryToken,
}: {
  kind: EmailActionKind;
  token: string;
}) {
  const t = useTranslations('auth.action');
  const toMessage = useErrorMessage();
  const [state, setState] = useState<State>(
    kind === 'reset' ? { kind: 'form' } : { kind: 'working' },
  );
  const [token, setToken] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const fromHash = tokenFromHash(window.location.hash);
    const found = fromHash || queryToken;
    if (found || window.location.hash || window.location.search)
      window.history.replaceState(null, '', window.location.pathname);
    setToken(found);
  }, [queryToken]);

  useEffect(() => {
    if (kind === 'reset' || started.current || token === null) return;
    started.current = true;
    if (!token) {
      setState({ kind: 'error', message: t('missingToken') });
      return;
    }
    const call =
      kind === 'verify' ? api.auth.verifyEmail(token) : api.auth.confirmEmailChange(token);
    call.then(
      (r) => setState({ kind: 'done', email: r.email }),
      (e: unknown) => setState({ kind: 'error', message: toMessage(e) }),
    );
  }, [kind, token, t, toMessage]);

  const loginLink = (
    <Link href="/login?mode=login" className={buttonClass({ size: 'lg', className: 'w-full' })}>
      {t('goLogin')}
    </Link>
  );

  if (state.kind === 'working') {
    return (
      <Shell>
        <p className="text-center text-fg-2" role="status" aria-live="polite">
          {t('working')}
        </p>
      </Shell>
    );
  }
  if (state.kind === 'error') {
    return (
      <Shell>
        <Result ok={false} title={t('failedTitle')} body={state.message} action={loginLink} />
      </Shell>
    );
  }
  if (state.kind === 'done') {
    const title =
      kind === 'verify'
        ? t('verifiedTitle')
        : kind === 'change'
          ? t('changedTitle')
          : t('resetTitleDone');
    const body =
      kind === 'reset'
        ? t('resetDone')
        : t(kind === 'verify' ? 'verifiedBody' : 'changedBody', { email: state.email ?? '' });
    return (
      <Shell>
        <Result ok title={title} body={body} action={loginLink} />
      </Shell>
    );
  }
  return (
    <Shell>
      <ResetForm token={token ?? ''} onDone={() => setState({ kind: 'done' })} />
    </Shell>
  );
}

function ResetForm({ token, onDone }: { token: string; onDone(): void }) {
  const t = useTranslations('auth.action');
  const ta = useTranslations('auth');
  const toMessage = useErrorMessage();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = { p: useId(), c: useId() };

  const submit = async () => {
    setError(null);
    if (!token) return setError(t('missingToken'));
    if (!passwordResetSchema.shape.password.safeParse(password).success)
      return setError(ta('errors.password'));
    if (password !== confirm) return setError(t('mismatch'));
    setBusy(true);
    try {
      await api.auth.resetPassword({ token, password });
      onDone();
    } catch (e) {
      setError(toMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const input = cn(
    'h-12 w-full rounded-xl border bg-white/[0.04] px-4 text-base text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent focus:bg-white/[0.07] focus-visible:outline-none',
    error ? 'border-danger' : 'border-white/10',
  );
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{t('resetTitle')}</h1>
      <p className="text-fg-2">{t('resetHint')}</p>
      <div>
        <label htmlFor={ids.p} className="mb-1.5 block text-sm font-medium text-fg-2">
          {t('newPassword')}
        </label>
        <div className="relative">
          <input
            id={ids.p}
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={cn(input, 'pr-12')}
            aria-invalid={Boolean(error) || undefined}
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-label={show ? ta('hidePassword') : ta('showPassword')}
            aria-pressed={show}
            className="absolute right-1 top-1/2 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-fg-3 hover:text-fg"
          >
            {show ? (
              <EyeOff className="size-5" aria-hidden />
            ) : (
              <Eye className="size-5" aria-hidden />
            )}
          </button>
        </div>
        <p className="mt-1.5 text-xs text-fg-3">{ta('passwordHint')}</p>
      </div>
      <div>
        <label htmlFor={ids.c} className="mb-1.5 block text-sm font-medium text-fg-2">
          {t('confirmPassword')}
        </label>
        <input
          id={ids.c}
          type={show ? 'text' : 'password'}
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className={input}
          aria-invalid={Boolean(error) || undefined}
        />
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" loading={busy}>
        {t('resetSubmit')}
      </Button>
    </form>
  );
}
