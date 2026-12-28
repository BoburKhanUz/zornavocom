'use client';

import {
  emailLoginSchema,
  emailRegisterSchema,
  uzPhoneSchema,
  type TelegramBotStartResult,
} from '@zornavo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Eye, EyeOff, MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Tabs } from '@/components/ui/tabs';
import { api, ERROR_CODES, isApiError } from '@/lib/api';
import { useApiErrorText } from '@/lib/api/error-text';
import type { AuthSession } from '@/lib/api/schemas';
import { usePublicSettings } from '@/lib/listener-config';
import { getRuntimeConfig } from '@/lib/runtime-config';
import { z } from 'zod';
import { formatDuration } from '@/lib/utils/format';
import { MOCK_MFA_EMAIL, MOCK_OTP_CODE } from '@/lib/api/mock/constants';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { MfaChallenge } from './mfa-challenge';
import { OtpInput } from './otp-input';
import { SocialButtons } from './social-buttons';
import { loadPendingTelegram, savePendingTelegram, TelegramFlow } from './telegram-flow';
import { Turnstile } from './turnstile';

type Method = 'phone' | 'email';

export function useErrorMessage() {
  const t = useTranslations('auth.errors');
  const apiText = useApiErrorText();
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
      case ERROR_CODES.emailNotVerified:
        return t('emailNotVerified');
      case ERROR_CODES.accountExists:
        return t('accountExists');
      case ERROR_CODES.invalidEmailToken:
        return t('invalidToken');
      case ERROR_CODES.network:
        return t('network');
      default:
        return e.statusCode === 429 ? t('tooMany') : (apiText(e) ?? t('generic'));
    }
  };
}

/** "+998" dan keyingi 9 raqamni "90 123 45 67" ko'rinishida formatlash. */
export const formatLocal = (digits: string) => {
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
  // Kod avval Telegram'ga borishi mumkin; qaysi kanaldan ketgani aytilmaydi (raqam ro'yxatda borligi bilinmasin).
  const settings = usePublicSettings();
  const telegramFirst = Boolean(settings.telegram_bot && settings.otp_telegram_first);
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
              {t(telegramFirst ? 'codeAny' : 'code')}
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
          {telegramFirst && <p className="text-sm text-fg-3">{t('telegramHint')}</p>}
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
                {t(telegramFirst ? 'resendSms' : 'resend')}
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

type EmailMode = 'login' | 'register' | 'forgot' | 'verifySent' | 'resetSent';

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
  const [mode, setMode] = useState<EmailMode>(initialMode);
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

  const switchMode = (next: EmailMode) => {
    setMode(next);
    setErrors({});
  };

  const resend = async (token?: string) => {
    setBusy(true);
    try {
      if (mode === 'resetSent') await api.auth.forgotPassword({ email, captchaToken: token });
      else await api.auth.resendVerification({ email, captchaToken: token });
      captcha.reset();
      toast({ message: t('linkResent') });
    } catch (e) {
      if (isApiError(e) && e.code === ERROR_CODES.captchaRequired)
        captcha.require((tok) => void resend(tok));
      else setErrors({ form: toMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const submit = async (token?: string) => {
    const next: typeof errors = {};
    if (mode === 'register') {
      const p = emailRegisterSchema.safeParse({ email, password, displayName: name.trim() });
      if (!p.success) {
        const f = z.flattenError(p.error).fieldErrors;
        if (f.email) next.email = te('email');
        if (f.password) next.password = te('password');
        if (f.displayName) next.name = te('name');
      }
    } else if (mode === 'forgot') {
      if (!emailLoginSchema.shape.email.safeParse(email).success) next.email = te('email');
    } else if (!emailLoginSchema.safeParse({ email, password }).success) {
      if (!emailLoginSchema.shape.email.safeParse(email).success) next.email = te('email');
      if (!password) next.password = te('password');
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      if (mode === 'register') {
        await api.auth.emailRegister({
          email,
          password,
          displayName: name.trim(),
          captchaToken: token,
        });
        captcha.reset();
        switchMode('verifySent');
      } else if (mode === 'forgot') {
        await api.auth.forgotPassword({ email, captchaToken: token });
        captcha.reset();
        switchMode('resetSent');
      } else {
        const session = await api.auth.emailLogin({ email, password, captchaToken: token });
        captcha.reset();
        onSuccess(session);
      }
    } catch (e) {
      if (isApiError(e) && e.code === ERROR_CODES.captchaRequired)
        captcha.require((tok) => void submit(tok));
      else if (isApiError(e) && e.code === ERROR_CODES.emailNotVerified) switchMode('verifySent');
      else setErrors({ form: toMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'verifySent' || mode === 'resetSent') {
    return (
      <div className="space-y-4" role="status" aria-live="polite">
        <div className="flex items-start gap-3 rounded-xl border border-accent/30 bg-accent/10 p-4">
          <MailCheck className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
          <div>
            <p className="font-semibold text-fg">{t('checkEmailTitle')}</p>
            <p className="mt-1 text-sm text-fg-2">
              {mode === 'verifySent'
                ? t('checkEmailVerify', { email })
                : t('checkEmailReset', { email })}
            </p>
          </div>
        </div>
        {errors.form && (
          <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
            {errors.form}
          </p>
        )}
        {captcha.node}
        <Button
          variant="outline"
          size="lg"
          className="w-full"
          loading={busy}
          onClick={() => void resend()}
        >
          {t('resendLink')}
        </Button>
        <button
          type="button"
          onClick={() => switchMode('login')}
          className="block w-full text-center text-sm font-semibold text-fg hover:underline"
        >
          {t('backToLogin')}
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="space-y-4"
      noValidate
    >
      {mode === 'forgot' && <p className="text-sm text-fg-2">{t('forgotHint')}</p>}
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
      {mode !== 'forgot' && (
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
      )}
      {mode === 'login' && (
        <div className="-mt-1 text-right">
          <button
            type="button"
            onClick={() => switchMode('forgot')}
            className="text-sm font-medium text-fg-2 hover:text-fg hover:underline"
          >
            {t('forgotPassword')}
          </button>
        </div>
      )}
      {errors.form && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {errors.form}
        </p>
      )}
      {captcha.node}
      <Button type="submit" size="lg" className="w-full" loading={busy}>
        {mode === 'register' ? t('register') : mode === 'forgot' ? t('sendLink') : t('login')}
      </Button>
      <p className="text-center text-sm text-fg-2">
        {mode === 'forgot' ? (
          <button
            type="button"
            onClick={() => switchMode('login')}
            className="font-semibold text-fg hover:underline"
          >
            {t('backToLogin')}
          </button>
        ) : (
          <>
            {mode === 'register' ? t('haveAccount') : t('noAccount')}{' '}
            <button
              type="button"
              onClick={() => switchMode(mode === 'register' ? 'login' : 'register')}
              className="font-semibold text-fg hover:underline"
            >
              {mode === 'register' ? t('login') : t('register')}
            </button>
          </>
        )}
      </p>
      {mode === 'login' && getRuntimeConfig().useMocks && MOCK_MFA_EMAIL && (
        <p className="rounded-lg bg-accent/10 px-3 py-2 text-center text-xs text-accent">
          {t('mockMfaHint', { email: MOCK_MFA_EMAIL })}
        </p>
      )}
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

/** Kirish/ro'yxatdan o'tish shakli: telefon + SMS kod, email, Google, Apple va Telegram. */
export function AuthForm({
  onSuccess,
  initialMode = 'login',
}: {
  onSuccess?(): void;
  initialMode?: 'login' | 'register';
}) {
  const t = useTranslations('auth');
  const [method, setMethod] = useState<Method>('phone');
  const toMessage = useErrorMessage();
  const setUser = useAuth((s) => s.setUser);
  const qc = useQueryClient();
  const captchaPhone = useCaptcha();
  const captchaEmail = useCaptcha();
  const tabBase = useId();

  const requireMfa = useAuth((s) => s.requireMfa);
  const tm = useTranslations('mfa');
  const [mfaStep, setMfaStep] = useState(false);
  const telegramBot = usePublicSettings().telegram_bot;
  const [telegram, setTelegram] = useState<TelegramBotStartResult | null>(null);
  // Telegram'dan qaytganda sahifa qayta yuklangan bo'lsa — kod kiritish oynasi tiklanadi.
  useEffect(() => setTelegram(loadPendingTelegram()), []);
  const startTelegram = async () => {
    const r = await api.auth.telegramBotStart();
    savePendingTelegram(r);
    setTelegram(r);
  };

  const welcome = (session: AuthSession) => {
    toast({ message: t('welcome', { name: session.user.displayName }) });
    onSuccess?.();
  };
  const done = (session: AuthSession) => {
    // SEC2-N01: 2FA yoqilgan akkaunt — sessiya 2FA kodi bilan tasdiqlanmaguncha foydalanuvchi kirgan hisoblanmaydi.
    if (session.mfaRequired) {
      requireMfa();
      setMfaStep(true);
      return;
    }
    setUser(session.user);
    void qc.invalidateQueries();
    welcome(session);
  };

  const providerError = (e: unknown) => toast({ message: toMessage(e), tone: 'error' });

  if (mfaStep)
    return (
      <section aria-labelledby={`${tabBase}-mfa-title`} className="space-y-4">
        <div>
          <h2 id={`${tabBase}-mfa-title`} className="text-lg font-bold">
            {tm('title')}
          </h2>
          <p className="mt-1 text-sm text-fg-2">{tm('subtitle')}</p>
        </div>
        <MfaChallenge onDone={welcome} onCancel={() => setMfaStep(false)} />
      </section>
    );

  if (telegram)
    return (
      <TelegramFlow
        pending={telegram}
        onRestart={startTelegram}
        onBack={() => {
          savePendingTelegram(null);
          setTelegram(null);
        }}
        onSuccess={done}
        toMessage={toMessage}
      />
    );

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
      <SocialButtons
        onDone={done}
        onError={providerError}
        onTelegram={telegramBot ? startTelegram : undefined}
        divider={
          <div className="flex items-center gap-3 text-xs uppercase tracking-wider text-fg-3">
            <span className="h-px flex-1 bg-white/10" />
            {t('or')}
            <span className="h-px flex-1 bg-white/10" />
          </div>
        }
      />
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
