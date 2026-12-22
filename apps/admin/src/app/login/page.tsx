'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import { BrandLockup, Button, Callout, Card, CardBody, Field, Input, LocaleSwitcher, OtpInput, Turnstile, cn, publicEnv, safeNextPath } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi, MOCK_TOTP, PERSONAS, type Persona } from '@/lib/api';
import { errorCode } from '@/lib/errors';

function LoginInner() {
  const { t } = useT();
  const api = getApi();
  const router = useRouter();
  const qc = useQueryClient();
  const params = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const [stage, setStage] = useState<'password' | 'totp'>('password');
  const [mfaToken, setMfaToken] = useState('');
  const [persona, setPersona] = useState<Persona>('super_admin');
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needsCaptcha = !publicEnv.useMocks && !!publicEnv.turnstileSiteKey;
  const schema = z.object({ email: z.string().email(t('validation.email')), password: z.string().min(1, t('validation.required')) });
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { email: publicEnv.useMocks ? 'akmal@zornavo.com' : '', password: publicEnv.useMocks ? 'demo-parol' : '' } });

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
  const verify = async (c: string) => {
    setBusy(true);
    setErr(null);
    try {
      const me = await api.verifyTotp(mfaToken, c);
      qc.setQueryData(['admin-me'], me);
      router.replace(next);
    } catch {
      setErr(t('auth.invalidCode'));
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
                    <Input {...form.register('email')} type="email" autoComplete="username" autoFocus />
                  </Field>
                  <Field label={t('auth.password')} error={form.formState.errors.password?.message}>
                    <Input {...form.register('password')} type="password" autoComplete="current-password" />
                  </Field>
                  {publicEnv.useMocks && (
                    <fieldset>
                      <legend className="mb-2 text-sm font-medium text-fg">{t('login.persona')}</legend>
                      <div className="grid grid-cols-3 gap-2">
                        {PERSONAS.map((p) => (
                          <button key={p} type="button" aria-pressed={persona === p} onClick={() => setPersona(p)} className={cn('min-h-11 rounded-lg border px-2 text-sm font-medium transition-colors', persona === p ? 'border-accent bg-accent/10 text-fg' : 'border-line-strong text-fg-muted hover:border-white/25')}>
                            {t(`roles.${p}`)}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  {needsCaptcha && <Turnstile siteKey={publicEnv.turnstileSiteKey} onToken={setCaptcha} />}
                  {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
                  <Button type="submit" size="lg" loading={busy}>{t('auth.signIn')}</Button>
                </form>
              </>
            ) : (
              <>
                <button type="button" onClick={() => { setStage('password'); setErr(null); setCode(''); }} className="inline-flex items-center gap-1.5 self-start rounded text-sm text-fg-muted hover:text-fg">
                  <ArrowLeft className="size-4" /> {t('login.back')}
                </button>
                <div className="flex size-12 items-center justify-center rounded-xl bg-accent/15 text-accent"><ShieldCheck className="size-6" /></div>
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-fg">{t('login.totpTitle')}</h1>
                  <p className="mt-1.5 text-sm text-fg-muted">{t('login.totpBody')}</p>
                </div>
                <OtpInput value={code} onChange={setCode} label={t('auth.code')} autoFocus invalid={!!err} disabled={busy} onComplete={(v) => void verify(v)} />
                {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
                <Button size="lg" loading={busy} disabled={code.length !== 6} onClick={() => void verify(code)}>{t('common.confirm')}</Button>
                <p className="flex items-center gap-1.5 text-xs text-fg-subtle"><KeyRound className="size-3.5" /> {t('login.useBackup')}</p>
              </>
            )}
            {publicEnv.useMocks && <Callout tone="info">{t('login.mockHint', { code: MOCK_TOTP })}</Callout>}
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
