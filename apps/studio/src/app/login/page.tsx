'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { BarChart3, CalendarClock, FileSignature, Lock, Mail, Smartphone } from 'lucide-react';
import {
  BrandLockup,
  Button,
  Callout,
  Field,
  Input,
  LocaleSwitcher,
  OtpInput,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Turnstile,
  cn,
  publicEnv,
  safeNextPath,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi, MOCK_OTP } from '@/lib/api';
import { PERSONAS, type Persona } from '@/lib/mock-constants';
import { PhoneInput, formatUzPhone } from '@/components/phone-input';
import { useMode } from '@/components/root-providers';

function PersonaPicker({ value, onChange }: { value: Persona; onChange: (p: Persona) => void }) {
  const { t } = useT();
  return (
    <fieldset className="rounded-xl border border-dashed border-accent/30 bg-accent/[0.03] p-3">
      <legend className="px-1 text-xs font-medium text-amber-200">{t('login.personaHint')}</legend>
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {PERSONAS.map((p) => (
          <label
            key={p}
            className={cn(
              'flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-sm transition-colors',
              value === p ? 'bg-accent/15 text-fg' : 'text-fg-muted hover:bg-white/5',
            )}
          >
            <input
              type="radio"
              name="persona"
              value={p}
              checked={value === p}
              onChange={() => onChange(p)}
              className="accent-[#facc15]"
            />
            {t(`login.personas.${p}`)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function LoginForm() {
  const { t } = useT();
  const mode = useMode();
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const api = getApi();
  const next = safeNextPath(params.get('next'));
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [telegramFirst, setTelegramFirst] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [persona, setPersona] = useState<Persona>(mode === 'label' ? 'label_owner' : 'artist');
  const [captcha, setCaptcha] = useState<string | null>(null);
  const needsCaptcha = !!publicEnv.turnstileSiteKey && !publicEnv.useMocks;
  const onToken = useCallback((tok: string | null) => setCaptcha(tok), []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const finish = async () => {
    await qc.invalidateQueries();
    router.replace(next);
  };
  // 2FA yoqilgan akkaunt: SMS/parol to'g'ri, endi TOTP yoki zaxira kod (aks holda kabinet 403 MFA_REQUIRED da qotadi).
  const [mfa, setMfa] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaError, setMfaError] = useState<string | null>(null);
  const afterLogin = async (r: { mfaRequired: boolean }) => {
    if (r.mfaRequired) {
      setMfa(true);
      setBusy(false);
      return;
    }
    await finish();
  };
  const submitMfa = async () => {
    const value = mfaCode.trim();
    if (value.length < 6) return;
    setBusy(true);
    setMfaError(null);
    try {
      await api.mfaVerify(value);
      await finish();
    } catch {
      setMfaError(t('auth.mfaInvalid'));
      setMfaCode('');
      setBusy(false);
    }
  };

  const requestCode = async () => {
    if (phone.length !== 9) {
      setPhoneError(t('validation.phone'));
      return;
    }
    setPhoneError(null);
    setBusy(true);
    try {
      await api.requestOtp(`+998${phone}`, captcha);
      setStep('code');
      void api.telegramFirst().then(setTelegramFirst);
      setCode('');
      setCooldown(60);
    } catch {
      setPhoneError(t('common.errorHint'));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    if (value.length !== 6) return;
    setBusy(true);
    setCodeError(null);
    try {
      await afterLogin(await api.verifyOtp(`+998${phone}`, value, persona));
    } catch {
      setCodeError(t('auth.invalidCode'));
      setCode('');
      setBusy(false);
    }
  };

  const emailSchema = z.object({
    email: z.string().email(t('validation.email')),
    password: z.string().min(6, t('validation.min', { min: 6 })),
  });
  const emailForm = useForm<z.infer<typeof emailSchema>>({
    resolver: zodResolver(emailSchema),
    defaultValues: { email: '', password: '' },
  });
  const [emailError, setEmailError] = useState<string | null>(null);
  const onEmail = emailForm.handleSubmit(async (v) => {
    setEmailError(null);
    try {
      await afterLogin(await api.emailLogin(v.email, v.password, persona, captcha));
    } catch {
      setEmailError(t('auth.invalidCredentials'));
    }
  });

  return (
    <div className="flex flex-col gap-5">
      {params.get('expired') && <Callout tone="warning">{t('auth.sessionExpired')}</Callout>}
      {mfa ? (
        <form
          className="flex flex-col gap-4"
          data-testid="mfa-step"
          onSubmit={(e) => {
            e.preventDefault();
            void submitMfa();
          }}
          noValidate
        >
          <div>
            <h2 className="text-lg font-semibold text-fg">{t('auth.mfaTitle')}</h2>
            <p className="mt-1 text-sm text-fg-muted">{t('auth.mfaBody')}</p>
          </div>
          <Field label={t('auth.mfaCode')} error={mfaError ?? undefined}>
            <Input
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              autoComplete="one-time-code"
              inputMode="text"
              maxLength={20}
              autoFocus
              className="tabular tracking-widest"
            />
          </Field>
          <Button type="submit" size="lg" loading={busy} disabled={mfaCode.trim().length < 6}>
            {t('auth.mfaVerify')}
          </Button>
        </form>
      ) : (
        <Tabs defaultValue="phone">
          <TabsList className="grid grid-cols-2">
            <TabsTrigger value="phone" className="justify-center">
              <Smartphone className="size-4" /> {t('auth.byPhone')}
            </TabsTrigger>
            <TabsTrigger value="email" className="justify-center">
              <Mail className="size-4" /> {t('auth.byEmail')}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="phone">
            {step === 'phone' ? (
              <form
                className="flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void requestCode();
                }}
                noValidate
              >
                <Field
                  label={t('auth.phone')}
                  hint={t('auth.phoneHint')}
                  error={phoneError ?? undefined}
                >
                  <PhoneInput value={phone} onChange={setPhone} autoFocus />
                </Field>
                {needsCaptcha && (
                  <Turnstile siteKey={publicEnv.turnstileSiteKey} onToken={onToken} />
                )}
                <Button type="submit" size="lg" loading={busy} disabled={needsCaptcha && !captcha}>
                  {t('auth.getCode')}
                </Button>
              </form>
            ) : (
              <form
                className="flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void verify();
                }}
              >
                <div>
                  <p className="text-sm text-fg-muted">
                    {t('auth.codeSentTo', { phone: `+998 ${formatUzPhone(phone)}` })}
                  </p>
                  <button
                    type="button"
                    className="mt-1 text-sm font-medium text-accent hover:underline"
                    onClick={() => setStep('phone')}
                  >
                    {t('auth.changePhone')}
                  </button>
                  {telegramFirst && (
                    <p className="mt-2 text-xs text-fg-subtle">{t('auth.telegramHint')}</p>
                  )}
                </div>
                <OtpInput
                  value={code}
                  onChange={setCode}
                  label={t('auth.code')}
                  autoFocus
                  invalid={!!codeError}
                  onComplete={(v) => void verify(v)}
                  disabled={busy}
                />
                {codeError && (
                  <p role="alert" className="text-sm text-red-400">
                    {codeError}
                  </p>
                )}
                <Button type="submit" size="lg" loading={busy} disabled={code.length !== 6}>
                  {t('auth.verify')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={cooldown > 0}
                  onClick={() => void requestCode()}
                >
                  {cooldown > 0 ? t('auth.resendIn', { sec: cooldown }) : t('auth.resend')}
                </Button>
              </form>
            )}
          </TabsContent>
          <TabsContent value="email">
            <form className="flex flex-col gap-4" onSubmit={onEmail} noValidate>
              <Field label={t('auth.email')} error={emailForm.formState.errors.email?.message}>
                <Input type="email" autoComplete="email" {...emailForm.register('email')} />
              </Field>
              <Field
                label={t('auth.password')}
                error={emailForm.formState.errors.password?.message}
              >
                <Input
                  type="password"
                  autoComplete="current-password"
                  {...emailForm.register('password')}
                />
              </Field>
              {emailError && (
                <p role="alert" className="text-sm text-red-400">
                  {emailError}
                </p>
              )}
              {needsCaptcha && <Turnstile siteKey={publicEnv.turnstileSiteKey} onToken={onToken} />}
              <Button type="submit" size="lg" loading={emailForm.formState.isSubmitting}>
                {t('auth.signIn')}
              </Button>
            </form>
          </TabsContent>
        </Tabs>
      )}
      {publicEnv.useMocks && (
        <>
          <PersonaPicker value={persona} onChange={setPersona} />
          <p className="text-center text-xs text-fg-subtle">
            {t('auth.mockHint', { code: MOCK_OTP })}
          </p>
        </>
      )}
      <p className="flex items-center justify-center gap-1.5 text-center text-xs text-fg-subtle">
        <Lock className="size-3.5" aria-hidden /> {t('auth.secureNote')}
      </p>
    </div>
  );
}

export default function LoginPage() {
  const { t } = useT();
  const mode = useMode();
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden border-r border-line bg-bg-raised lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          className="pointer-events-none absolute -left-32 -top-32 size-[520px] rounded-full bg-accent/20 blur-[120px]"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -bottom-40 right-0 size-[420px] rounded-full bg-amber-600/10 blur-[120px]"
          aria-hidden
        />
        <BrandLockup product={mode === 'artist' ? 'Artist' : 'Leybl'} className="relative" />
        <div className="relative max-w-md">
          <h2 className="text-4xl font-extrabold leading-tight tracking-tight text-fg text-balance">
            {t('login.heroTitle')}
          </h2>
          <ul className="mt-8 flex flex-col gap-5">
            {[
              [CalendarClock, t('login.heroPoints.a')],
              [BarChart3, t('login.heroPoints.b')],
              [FileSignature, t('login.heroPoints.c')],
            ].map(([Icon, text], i) => {
              const I = Icon as typeof CalendarClock;
              return (
                <li key={i} className="flex items-start gap-3 text-fg-muted">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
                    <I className="size-[18px]" />
                  </span>
                  <span className="pt-1.5">{text as string}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <p className="relative text-xs text-fg-subtle">© 2026 ZoʻrNavo</p>
      </aside>
      <main className="flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <span className="lg:hidden">
            <BrandLockup product={mode === 'artist' ? 'Artist' : 'Leybl'} />
          </span>
          <span className="ml-auto">
            <LocaleSwitcher />
          </span>
        </div>
        <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center py-10">
          <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">
            {t('login.title')}
          </h1>
          <p className="mb-8 mt-2 text-fg-muted">
            {mode === 'artist' ? t('login.subtitleArtist') : t('login.subtitleLabel')}
          </p>
          <Suspense>
            <LoginForm />
          </Suspense>
          <p className="mt-8 text-center text-sm text-fg-subtle">{t('login.noAccount')}</p>
        </div>
      </main>
    </div>
  );
}
