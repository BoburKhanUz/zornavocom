'use client';
import { Suspense, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import {
  BrandLockup,
  Button,
  Callout,
  Card,
  CardBody,
  Field,
  Input,
  LocaleSwitcher,
  MfaCodeEntry,
  OtpInput,
  RecoveryCodesList,
  Turnstile,
  cn,
  publicEnv,
  readCookie,
  safeNextPath,
} from '@zornavo/panel-ui';
import { CSRF_COOKIE } from '@zornavo/panel-ui/security';
import { useT } from '@/lib/i18n';
import { DEMO_LOGIN, getApi, MOCK_TOTP, PERSONAS, type Persona } from '@/lib/api';
import { errorCode } from '@/lib/errors';
import { enrolErrorKey, withBootstrapStepUp } from '@/lib/mfa-errors';

function LoginInner() {
  const { t } = useT();
  const api = getApi();
  const router = useRouter();
  const qc = useQueryClient();
  const params = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const [stage, setStage] = useState<'password' | 'totp' | 'enrol'>('password');
  // Birinchi 2FA omili (xodim): token → QR → kod → zaxira kodlar → keyingi kod bilan /auth/mfa/verify.
  const [enrolToken, setEnrolToken] = useState('');
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [mfaToken, setMfaToken] = useState('');
  const [persona, setPersona] = useState<Persona>('super_admin');
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needsCaptcha = !publicEnv.useMocks && !!publicEnv.turnstileSiteKey;
  const schema = z.object({
    email: z.string().email(t('validation.email')),
    password: z.string().min(1, t('validation.required')),
  });
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: publicEnv.useMocks ? DEMO_LOGIN : { email: '', password: '' },
  });

  const submit = form.handleSubmit(async (v) => {
    if (needsCaptcha && !captcha) return setErr(t('auth.turnstile'));
    setBusy(true);
    setErr(null);
    try {
      const r = await api.login(v.email, v.password, persona, captcha ?? undefined);
      setMfaToken(r.mfaToken);
      setStage('totp');
    } catch (e) {
      setErr(errorCode(e) === 'RATE_LIMITED' ? t('login.locked') : t('auth.invalidCredentials'));
    } finally {
      setBusy(false);
    }
  });
  useEffect(() => {
    if (setup)
      void QRCode.toDataURL(setup.otpauthUrl, {
        margin: 1,
        width: 200,
        color: { dark: '#09090b', light: '#ffffff' },
      }).then(setQr);
  }, [setup]);
  // Sessiya hali tirik bo'lsa parol qayta so'ralmaydi: 2FA amalda — panelga, muddati (12 soat) tugagan — faqat kod.
  useEffect(() => {
    if (publicEnv.useMocks || !readCookie(CSRF_COOKIE)) return;
    let live = true;
    getApi()
      .me()
      .then((me) => {
        if (!live) return;
        qc.setQueryData(['admin-me'], me);
        router.replace(next);
      })
      .catch((e: unknown) => {
        if (live && errorCode(e) === 'MFA_REQUIRED') setStage('totp');
      });
    return () => {
      live = false;
    };
  }, [qc, router, next]);
  const enrolFail = (e: unknown) => {
    const k = enrolErrorKey(errorCode(e));
    if (k === 'login.errAlreadyEnabled') setStage('totp');
    setErr(t(k));
  };
  // Bootstrap (birinchi super admin): parol bilan step-up — parol hozirgina 1-bosqichda kiritilgan.
  const bootstrapOpts = () => ({
    enrolToken: enrolToken.trim() || undefined,
    password: form.getValues('password'),
    stepUpPassword: (p: string) => api.stepUpPassword(p),
  });
  const startEnrol = async () => {
    setBusy(true);
    setErr(null);
    try {
      setSetup(
        await withBootstrapStepUp(
          () => api.totpSetup(enrolToken.trim() || undefined),
          bootstrapOpts(),
        ),
      );
    } catch (e) {
      enrolFail(e);
    } finally {
      setBusy(false);
    }
  };
  const confirmEnrol = async (c: string) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await withBootstrapStepUp(
        () => api.totpConfirm(c, enrolToken.trim() || undefined),
        bootstrapOpts(),
      );
      setRecovery(r.recoveryCodes);
    } catch (e) {
      enrolFail(e);
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  const finishEnrol = () => {
    // Tasdiqlash sessiyani 2FA bilan belgilamaydi: keyingi TOTP kod bilan odatdagi tasdiqlash.
    setSetup(null);
    setQr(null);
    setRecovery(null);
    setEnrolToken('');
    setCode('');
    setInfo(t('login.enrolDone'));
    setStage('totp');
  };
  const verify = async (c: string) => {
    setBusy(true);
    setErr(null);
    try {
      const me = await api.verifyTotp(mfaToken, c);
      qc.setQueryData(['admin-me'], me);
      router.replace(next);
    } catch (e) {
      setErr(errorCode(e) === 'RATE_LIMITED' ? t('login.locked') : t('auth.invalidCode'));
      setCode('');
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-[radial-gradient(ellipse_at_top,rgba(250,204,21,0.08),transparent_60%)]">
      <header className="flex h-16 items-center justify-between px-4 sm:px-8">
        <BrandLockup product="Admin" />
        <LocaleSwitcher />
      </header>
      <main className="flex flex-1 items-center justify-center px-4 pb-16">
        <Card className="w-full max-w-[420px]">
          <CardBody className="flex flex-col gap-5 p-6 sm:p-8">
            {stage === 'password' ? (
              <>
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-fg">{t('login.title')}</h1>
                  <p className="mt-1.5 text-sm text-fg-muted">{t('login.subtitle')}</p>
                </div>
                <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
                  <Field label={t('auth.email')} error={form.formState.errors.email?.message}>
                    <Input
                      {...form.register('email')}
                      type="email"
                      autoComplete="username"
                      autoFocus
                    />
                  </Field>
                  <Field label={t('auth.password')} error={form.formState.errors.password?.message}>
                    <Input
                      {...form.register('password')}
                      type="password"
                      autoComplete="current-password"
                    />
                  </Field>
                  {publicEnv.useMocks && (
                    <fieldset>
                      <legend className="mb-2 text-sm font-medium text-fg">
                        {t('login.persona')}
                      </legend>
                      <div className="grid grid-cols-3 gap-2">
                        {PERSONAS.map((p) => (
                          <button
                            key={p}
                            type="button"
                            aria-pressed={persona === p}
                            onClick={() => setPersona(p)}
                            className={cn(
                              'min-h-11 rounded-lg border px-2 text-sm font-medium transition-colors',
                              persona === p
                                ? 'border-accent bg-accent/10 text-fg'
                                : 'border-line-strong text-fg-muted hover:border-white/25',
                            )}
                          >
                            {t(`roles.${p}`)}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  {needsCaptcha && (
                    <Turnstile siteKey={publicEnv.turnstileSiteKey} onToken={setCaptcha} />
                  )}
                  {err && (
                    <p role="alert" className="text-sm text-red-400">
                      {err}
                    </p>
                  )}
                  <Button type="submit" size="lg" loading={busy}>
                    {t('auth.signIn')}
                  </Button>
                </form>
              </>
            ) : stage === 'enrol' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setStage('totp');
                    setErr(null);
                    setCode('');
                    setSetup(null);
                    setRecovery(null);
                  }}
                  className="inline-flex items-center gap-1.5 self-start rounded text-sm text-fg-muted hover:text-fg"
                >
                  <ArrowLeft className="size-4" /> {t('common.back')}
                </button>
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-fg">
                    {recovery ? t('login.recoveryTitle') : t('login.totpSetupTitle')}
                  </h1>
                  <p className="mt-1.5 text-sm text-fg-muted">
                    {recovery
                      ? t('login.recoveryBody')
                      : setup
                        ? t('login.totpSetupBody')
                        : t('login.enrolTokenHint')}
                  </p>
                </div>
                {recovery ? (
                  // W35: kodlar faqat shu yerda bir marta ko'rsatiladi — nusxa / .txt yuklab olish, "saqladim" tasdig'idan keyin davom.
                  <RecoveryCodesList codes={recovery} product="Admin" onDone={finishEnrol} />
                ) : setup ? (
                  <>
                    {qr && (
                      <img
                        src={qr}
                        alt="QR"
                        width={200}
                        height={200}
                        className="self-center rounded-lg"
                      />
                    )}
                    <Field label={t('login.secretLabel')}>
                      <Input
                        readOnly
                        value={setup.secret}
                        className="font-mono"
                        onFocus={(e) => e.currentTarget.select()}
                      />
                    </Field>
                    <OtpInput
                      value={code}
                      onChange={setCode}
                      label={t('auth.code')}
                      invalid={!!err}
                      disabled={busy}
                      onComplete={(v) => void confirmEnrol(v)}
                    />
                    {err && (
                      <p role="alert" className="text-sm text-red-400">
                        {err}
                      </p>
                    )}
                    <Button
                      size="lg"
                      loading={busy}
                      disabled={code.length !== 6}
                      onClick={() => void confirmEnrol(code)}
                    >
                      {t('common.confirm')}
                    </Button>
                  </>
                ) : (
                  <>
                    <Field label={t('login.enrolTokenLabel')}>
                      <Input
                        value={enrolToken}
                        onChange={(e) => setEnrolToken(e.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                        autoFocus
                      />
                    </Field>
                    {err && (
                      <p role="alert" className="text-sm text-red-400">
                        {err}
                      </p>
                    )}
                    <Button size="lg" loading={busy} onClick={() => void startEnrol()}>
                      {t('login.enrolContinue')}
                    </Button>
                  </>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setStage('password');
                    setErr(null);
                    setInfo(null);
                    setCode('');
                  }}
                  className="inline-flex items-center gap-1.5 self-start rounded text-sm text-fg-muted hover:text-fg"
                >
                  <ArrowLeft className="size-4" /> {t('login.back')}
                </button>
                <div className="flex size-12 items-center justify-center rounded-xl bg-accent/15 text-accent">
                  <ShieldCheck className="size-6" />
                </div>
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-fg">
                    {t('login.totpTitle')}
                  </h1>
                  <p className="mt-1.5 text-sm text-fg-muted">{t('login.totpBody')}</p>
                </div>
                {info && <Callout tone="success">{info}</Callout>}
                {/* W35: autentifikator kodi yoki bir martalik zaxira kod (API audit + email xabar yuboradi). */}
                <MfaCodeEntry
                  label={t('auth.code')}
                  autoFocus
                  busy={busy}
                  error={err}
                  onSubmit={(v) => void verify(v)}
                />
                <button
                  type="button"
                  onClick={() => {
                    setStage('enrol');
                    setErr(null);
                    setInfo(null);
                    setCode('');
                  }}
                  className="self-start rounded text-sm text-accent hover:underline"
                >
                  {t('login.enrolStart')}
                </button>
              </>
            )}
            {publicEnv.useMocks && (
              <Callout tone="info">{t('login.mockHint', { code: MOCK_TOTP })}</Callout>
            )}
          </CardBody>
        </Card>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginInner />
    </Suspense>
  );
}
