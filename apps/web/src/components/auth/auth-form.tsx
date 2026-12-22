'use client';

import { emailLoginSchema, emailRegisterSchema, uzPhoneSchema } from '@zornavo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Tabs } from '@/components/ui/tabs';
import { api, ERROR_CODES, isApiError } from '@/lib/api';
import type { AuthSession } from '@/lib/api/schemas';
import { getRuntimeConfig } from '@/lib/runtime-config';
import { formatDuration } from '@/lib/utils/format';
import { MOCK_OTP_CODE } from '@/lib/api/mock/constants';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { OtpInput } from './otp-input';
import { Turnstile } from './turnstile';

type Method = 'phone' | 'email';

function useErrorMessage() {
  const t = useTranslations('auth.errors');
  return (e: unknown): string => {
    if (!isApiError(e)) return t('generic');
    switch (e.code) {
      case ERROR_CODES.otpInvalid:
        return t('otpInvalid');
      case ERROR_CODES.otpExpired:
        return t('otpExpired');
      case ERROR_CODES.tooManyRequests:
        return t('tooMany');
      case ERROR_CODES.invalidCredentials:
        return t('credentials');
      case ERROR_CODES.emailTaken:
        return t('emailTaken');
      case ERROR_CODES.registrationAccepted:
        return t('registrationAccepted');
      case ERROR_CODES.network:
        return t('network');
      default:
        return e.statusCode === 429 ? t('tooMany') : t('generic');
    }
  };
}

/** "+998" dan keyingi 9 raqamni "90 123 45 67" ko'rinishida formatlash. */
const formatLocal = (digits: string) => {
  const d = digits.slice(0, 9);
  return [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(' ');
};

function Field({
  label,
  error,
  children,
  id,
  hint,
}: {
  label: string;
  error?: string | null;
  children: ReactNode;
  id: string;
  hint?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-fg-2">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-fg-3">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const inputClass = (invalid?: boolean) =>
  cn(
    'h-12 w-full rounded-xl border bg-white/[0.04] px-4 text-base text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent focus:bg-white/[0.07] focus-visible:outline-none',
    invalid ? 'border-danger' : 'border-white/10',
  );

function PhoneFlow({
  onSuccess,
  captcha,
}: {
  onSuccess(s: AuthSession): void;
  captcha: CaptchaApi;
}) {
  const t = useTranslations('auth');
  const te = useTranslations('auth.errors');
  const toMessage = useErrorMessage();
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [digits, setDigits] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const phoneId = useId();
  const codeLabelId = useId();
  const phone = `+998${digits}`;

  useEffect(() => {
    if (step !== 'code') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [step]);
  const secondsLeft = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const request = async (token?: string) => {
    setError(null);
    if (!uzPhoneSchema.safeParse(phone).success) {
      setError(te('phone'));
      return;
    }
    setBusy(true);
    try {
      const res = await api.auth.requestPhoneOtp({ phone, captchaToken: token });
      captcha.reset();
      setResendAt(Date.now() + res.retryAfterSec * 1000);
      setNow(Date.now());
      if (step === 'code') toast({ message: t('resent') });
      setStep('code');
      setCode('');
    } catch (e) {
      if (isApiError(e) && e.code === ERROR_CODES.captchaRequired)
        captcha.require((tok) => void request(tok));
      else setError(toMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    if (value.length !== 6) {
      setError(te('code'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSuccess(await api.auth.verifyPhoneOtp({ phone, code: value }));
    } catch (e) {
      setError(toMessage(e));
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      {step === 'phone' ? (
        <motion.form
          key="phone"
          initial={{ opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -16 }}
          transition={{ duration: 0.18 }}
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void request();
          }}
          className="space-y-4"
          noValidate
        >
          <Field label={t('phone')} id={phoneId} error={error}>
            <div
              className={cn(
                inputClass(Boolean(error)),
                'flex items-center gap-2 px-0 focus-within:border-accent',
              )}
            >
              <span className="select-none pl-4 font-medium text-fg-2">+998</span>
              <input
                id={phoneId}
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                placeholder="90 123 45 67"
                data-autofocus
                value={formatLocal(digits)}
                aria-invalid={Boolean(error) || undefined}
                aria-describedby={error ? `${phoneId}-error` : undefined}
                onChange={(e) => {
                  let d = e.target.value.replace(/\D/g, '');
                  if (d.startsWith('998') && d.length > 9) d = d.slice(3);
                  setDigits(d.slice(0, 9));
                }}
                className="h-full min-w-0 flex-1 bg-transparent pr-4 text-base tracking-wide outline-none placeholder:text-fg-3 focus-visible:outline-none"
              />
            </div>
          </Field>
          {captcha.node}
          <Button
            type="submit"
            size="lg"
            className="w-full"
            loading={busy}
            disabled={digits.length < 9}
          >
            {t('getCode')}
          </Button>
        </motion.form>
      ) : (
        <motion.form
          key="code"
          initial={{ opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 16 }}
          transition={{ duration: 0.18 }}
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void verify();
          }}
          className="space-y-4"
          noValidate
        >
          <div className="flex items-start gap-2">
            <button
              type="button"
              onClick={() => {
                setStep('phone');
                setError(null);
              }}
              aria-label={t('changeNumber')}
              className="-ml-2 inline-flex size-10 shrink-0 items-center justify-center rounded-full text-fg-2 hover:bg-white/8 hover:text-fg"
            >
              <ArrowLeft className="size-5" aria-hidden />
            </button>
            <p className="pt-2 text-sm text-fg-2">
              {t('codeSent', { phone: `+998 ${formatLocal(digits)}` })}{' '}
              <button
                type="button"
                className="font-semibold text-fg underline-offset-2 hover:underline"
                onClick={() => setStep('phone')}
              >
                {t('changeNumber')}
              </button>
            </p>
          </div>
          <div>
            <span id={codeLabelId} className="mb-2 block text-sm font-medium text-fg-2">
              {t('code')}
            </span>
            <OtpInput
              value={code}
              onChange={setCode}
              onComplete={(v) => void verify(v)}
              invalid={Boolean(error)}
              disabled={busy}
              labelledBy={codeLabelId}
            />
            {error && (
              <p role="alert" className="mt-2 text-sm text-danger">
                {error}
              </p>
            )}
          </div>
          {captcha.node}
          <Button
            type="submit"
            size="lg"
            className="w-full"
            loading={busy}
            disabled={code.length !== 6}
          >
            {t('verify')}
          </Button>
          <div className="text-center text-sm" aria-live="polite">
            {secondsLeft > 0 ? (
              <span className="text-fg-3">
                {t('resendIn', { time: formatDuration(secondsLeft) })}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void request()}
                disabled={busy}
                className="font-semibold text-accent hover:underline"
              >
                {t('resend')}
              </button>
            )}
          </div>
          {getRuntimeConfig().useMocks && (
            <p className="rounded-lg bg-accent/10 px-3 py-2 text-center text-xs text-accent">
              {t('mockHint', { code: MOCK_OTP_CODE })}
            </p>
          )}
        </motion.form>
      )}
    </AnimatePresence>
  );
}

function EmailFlow({
  onSuccess,
  captcha,
  initialMode,
}: {
  onSuccess(s: AuthSession): void;
  captcha: CaptchaApi;
  initialMode: 'login' | 'register';
}) {
  const t = useTranslations('auth');
  const te = useTranslations('auth.errors');
  const toMessage = useErrorMessage();
  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{
    email?: string;
    password?: string;
    name?: string;
    form?: string;
  }>({});
  const ids = { email: useId(), password: useId(), name: useId() };

  const submit = async (token?: string) => {
    const next: typeof errors = {};
    if (mode === 'register') {
      const p = emailRegisterSchema.safeParse({ email, password, displayName: name.trim() });
      if (!p.success) {
        const f = p.error.flatten().fieldErrors;
        if (f.email) next.email = te('email');
        if (f.password) next.password = te('password');
        if (f.displayName) next.name = te('name');
      }
    } else if (!emailLoginSchema.safeParse({ email, password }).success) {
      if (!emailLoginSchema.shape.email.safeParse(email).success) next.email = te('email');
      if (!password) next.password = te('password');
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const session =
        mode === 'register'
          ? await api.auth.emailRegister({
              email,
              password,
              displayName: name.trim(),
              captchaToken: token,
            })
          : await api.auth.emailLogin({ email, password, captchaToken: token });
      captcha.reset();
      onSuccess(session);
    } catch (e) {
      if (isApiError(e) && e.code === ERROR_CODES.captchaRequired)
        captcha.require((tok) => void submit(tok));
      else setErrors({ form: toMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="space-y-4"
      noValidate
    >
      {mode === 'register' && (
        <Field label={t('displayName')} id={ids.name} error={errors.name}>
          <input
            id={ids.name}
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            aria-invalid={Boolean(errors.name) || undefined}
            className={inputClass(Boolean(errors.name))}
          />
        </Field>
      )}
      <Field label={t('email')} id={ids.email} error={errors.email}>
        <input
          id={ids.email}
          type="email"
          inputMode="email"
          autoComplete="email"
          data-autofocus
          value={email}
          onChange={(e) => setEmail(e.target.value.trim())}
          aria-invalid={Boolean(errors.email) || undefined}
          className={inputClass(Boolean(errors.email))}
          placeholder="siz@misol.uz"
        />
      </Field>
      <Field
        label={t('password')}
        id={ids.password}
        error={errors.password}
        hint={mode === 'register' ? t('passwordHint') : undefined}
      >
        <div className="relative">
          <input
            id={ids.password}
            type={show ? 'text' : 'password'}
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={Boolean(errors.password) || undefined}
            className={cn(inputClass(Boolean(errors.password)), 'pr-12')}
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-label={show ? t('hidePassword') : t('showPassword')}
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
      </Field>
      {errors.form && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {errors.form}
        </p>
      )}
      {captcha.node}
      <Button type="submit" size="lg" className="w-full" loading={busy}>
        {mode === 'register' ? t('register') : t('login')}
      </Button>
      <p className="text-center text-sm text-fg-2">
        {mode === 'register' ? t('haveAccount') : t('noAccount')}{' '}
        <button
          type="button"
          onClick={() => {
            setMode(mode === 'register' ? 'login' : 'register');
            setErrors({});
          }}
          className="font-semibold text-fg hover:underline"
        >
          {mode === 'register' ? t('login') : t('register')}
        </button>
      </p>
    </form>
  );
}

interface CaptchaApi {
  node: ReactNode;
  require(retry: (token: string) => void): void;
  reset(): void;
}

function useCaptcha(): CaptchaApi {
  const t = useTranslations('auth');
  const locale = useLocale();
  const [needed, setNeeded] = useState(false);
  const [failed, setFailed] = useState(false);
  const retry = useRef<((token: string) => void) | null>(null);
  return {
    require(fn) {
      retry.current = fn;
      setFailed(false);
      setNeeded(true);
    },
    reset() {
      setNeeded(false);
      retry.current = null;
    },
    node: needed ? (
      <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <p className="text-center text-sm text-fg-2">
          {failed ? t('captchaFailed') : t('captcha')}
        </p>
        {!failed && (
          <Turnstile
            locale={locale}
            onToken={(token) => {
              const fn = retry.current;
              setNeeded(false);
              fn?.(token);
            }}
            onError={() => setFailed(true)}
          />
        )}
      </div>
    ) : null,
  };
}

function ProviderButton({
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

const GoogleIcon = (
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
const TelegramIcon = (
  <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
    <circle cx="12" cy="12" r="11" fill="#29A9EB" />
    <path
      fill="#fff"
      d="m5.4 11.6 11.3-4.4c.5-.2 1 .1.8 1l-1.9 9c-.1.6-.5.8-1 .5l-2.9-2.1-1.4 1.4c-.2.2-.3.3-.6.3l.2-3 5.4-4.9c.2-.2 0-.3-.3-.1l-6.7 4.2-2.9-.9c-.6-.2-.6-.6.1-.9Z"
    />
  </svg>
);

/** Kirish/ro'yxatdan o'tish shakli: telefon + SMS kod, email, Google va Telegram. */
export function AuthForm({
  onSuccess,
  initialMode = 'login',
}: {
  onSuccess?(): void;
  initialMode?: 'login' | 'register';
}) {
  const t = useTranslations('auth');
  const [method, setMethod] = useState<Method>('phone');
  const [providerBusy, setProviderBusy] = useState<'google' | 'telegram' | null>(null);
  const setUser = useAuth((s) => s.setUser);
  const qc = useQueryClient();
  const captchaPhone = useCaptcha();
  const captchaEmail = useCaptcha();
  const tabBase = useId();

  const done = (session: AuthSession) => {
    setUser(session.user);
    void qc.invalidateQueries();
    toast({ message: t('welcome', { name: session.user.displayName }) });
    onSuccess?.();
  };

  const provider = async (kind: 'google' | 'telegram') => {
    // TODO(API): haqiqiy rejimda Google Identity Services (idToken) va Telegram Login Widget ulanadi
    // Build vaqtidagi shart: production build'da mock provayder kodi bundle'ga kirmaydi.
    if (process.env.ZORNAVO_MOCKS_COMPILED !== 'true' || !getRuntimeConfig().useMocks) {
      toast({ message: t('providerUnavailable') });
      return;
    }
    setProviderBusy(kind);
    try {
      done(
        kind === 'google'
          ? await api.auth.google({ idToken: 'mock-google-id-token' })
          : await api.auth.telegram({
              id: 1,
              first_name: 'Telegram',
              auth_date: Math.floor(Date.now() / 1000),
              hash: 'mock',
            }),
      );
    } catch {
      toast({ message: t('errors.generic'), tone: 'error' });
    } finally {
      setProviderBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <Tabs
        idBase={tabBase}
        label={t('title')}
        value={method}
        onChange={setMethod}
        items={[
          { value: 'phone', label: t('phoneTab') },
          { value: 'email', label: t('emailTab') },
        ]}
      />
      <div
        role="tabpanel"
        id={`${tabBase}-panel-${method}`}
        aria-labelledby={`${tabBase}-tab-${method}`}
      >
        {method === 'phone' ? (
          <PhoneFlow onSuccess={done} captcha={captchaPhone} />
        ) : (
          <EmailFlow onSuccess={done} captcha={captchaEmail} initialMode={initialMode} />
        )}
      </div>
      <div className="flex items-center gap-3 text-xs uppercase tracking-wider text-fg-3">
        <span className="h-px flex-1 bg-white/10" />
        {t('or')}
        <span className="h-px flex-1 bg-white/10" />
      </div>
      <div className="space-y-2.5">
        <ProviderButton
          icon={GoogleIcon}
          onClick={() => void provider('google')}
          busy={providerBusy === 'google'}
        >
          {t('google')}
        </ProviderButton>
        <ProviderButton
          icon={TelegramIcon}
          onClick={() => void provider('telegram')}
          busy={providerBusy === 'telegram'}
        >
          {t('telegram')}
        </ProviderButton>
      </div>
      <p className="text-center text-xs leading-relaxed text-fg-3">
        {t.rich('terms', {
          terms: (chunks) => (
            <Link href="/terms" className="underline hover:text-fg">
              {chunks}
            </Link>
          ),
          privacy: (chunks) => (
            <Link href="/privacy" className="underline hover:text-fg">
              {chunks}
            </Link>
          ),
        })}
      </p>
    </div>
  );
}
