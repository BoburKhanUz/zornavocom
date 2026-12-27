'use client';

import {
  formatDate,
  linkEmailSchema,
  type AppleLogin,
  type AuthProvider,
  type IdentityInfo,
  type Locale,
  type StepUpRequest,
  type TelegramLogin,
} from '@zornavo/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, Smartphone } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { formatLocal, useErrorMessage } from '@/components/auth/auth-form';
import { OtpInput } from '@/components/auth/otp-input';
import {
  AppleCredentialButton,
  AppleIcon,
  GoogleCredentialButton,
  GoogleIcon,
  ProviderButton,
  TelegramCredentialButton,
  TelegramIcon,
  availableProviders,
} from '@/components/auth/social-buttons';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Tabs } from '@/components/ui/tabs';
import { api, isApiError } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import {
  PROVIDER_ORDER,
  canUnlink,
  missingProviders,
  stepUpMethods,
  type SocialProvider,
  type StepUpMethod,
} from '@/lib/auth/login-methods';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';

const inputClass =
  'h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 text-[15px] text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent focus:bg-white/[0.07]';

const isStepUpError = (e: unknown) => isApiError(e) && e.code === 'STEP_UP_REQUIRED';
class StepUpCancelled extends Error {}

function ProviderIcon({ provider }: { provider: AuthProvider }) {
  const icon =
    provider === 'phone' ? (
      <Smartphone className="size-5" aria-hidden />
    ) : provider === 'email' ? (
      <Mail className="size-5" aria-hidden />
    ) : provider === 'google' ? (
      GoogleIcon
    ) : provider === 'apple' ? (
      AppleIcon
    ) : (
      TelegramIcon
    );
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-fg-2">
      {icon}
    </span>
  );
}

// ------------------------------------------------------------------ Step-up

function StepUpDialog({
  open,
  identities,
  forceTotp,
  onDone,
  onCancel,
}: {
  open: boolean;
  identities: IdentityInfo[];
  forceTotp: boolean;
  onDone(): void;
  onCancel(): void;
}) {
  const t = useTranslations('settings.loginMethods');
  const tp = useTranslations('settings.loginMethods.provider');
  const toMessage = useErrorMessage();
  const available = availableProviders();
  const [totp, setTotp] = useState(forceTotp);
  const methods = stepUpMethods(identities, available, totp);
  const [picked, setPicked] = useState<StepUpMethod | null>(null);
  const method = picked && methods.includes(picked) ? picked : methods[0];
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [smsSent, setSmsSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tabsId = useId();
  const phone = identities.find((i) => i.provider === 'phone')?.detail ?? '';

  const submit = async (body: StepUpRequest) => {
    setBusy(true);
    setError(null);
    try {
      await api.auth.stepUp(body);
      onDone();
    } catch (e) {
      if (isApiError(e) && e.code === 'STEP_UP_REQUIRES_TOTP') {
        setTotp(true);
        setCode('');
      }
      setError(toMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const sendSms = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.auth.requestStepUpSms();
      setSmsSent(true);
    } catch (e) {
      setError(toMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const label = (m: StepUpMethod) =>
    m === 'sms'
      ? t('stepUp.sms')
      : m === 'password'
        ? t('stepUp.password')
        : m === 'totp'
          ? t('stepUp.totp')
          : t('stepUp.social', { name: tp(m) });

  let body: ReactNode;
  if (!method) body = <p className="text-sm text-fg-2">{t('stepUp.noMethods')}</p>;
  else if (method === 'sms')
    body = smsSent ? (
      <div className="space-y-3">
        <p className="text-sm text-fg-2">{t('stepUp.smsSent', { phone })}</p>
        <OtpInput
          value={code}
          onChange={setCode}
          onComplete={(c) => void submit({ method: 'sms', code: c })}
          disabled={busy}
          invalid={Boolean(error)}
        />
        <Button
          className="w-full"
          loading={busy}
          disabled={code.length < 6}
          onClick={() => void submit({ method: 'sms', code })}
        >
          {t('stepUp.confirm')}
        </Button>
      </div>
    ) : (
      <Button className="w-full" loading={busy} onClick={() => void sendSms()}>
        {t('stepUp.sendSms', { phone })}
      </Button>
    );
  else if (method === 'password')
    body = (
      <form
        className="space-y-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (password) void submit({ method: 'password', password });
        }}
      >
        <label className="block text-sm font-medium text-fg-2" htmlFor={`${tabsId}-pw`}>
          {t('stepUp.password')}
        </label>
        <input
          id={`${tabsId}-pw`}
          type="password"
          autoComplete="current-password"
          data-autofocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputClass}
        />
        <Button type="submit" className="w-full" loading={busy} disabled={!password}>
          {t('stepUp.confirm')}
        </Button>
      </form>
    );
  else if (method === 'totp')
    body = (
      <div className="space-y-3">
        <p className="text-sm text-fg-2">{t('stepUp.totpHint')}</p>
        <OtpInput
          value={code}
          onChange={setCode}
          onComplete={(c) => void submit({ method: 'totp', code: c })}
          disabled={busy}
          invalid={Boolean(error)}
        />
        <Button
          className="w-full"
          loading={busy}
          disabled={code.length < 6}
          onClick={() => void submit({ method: 'totp', code })}
        >
          {t('stepUp.confirm')}
        </Button>
      </div>
    );
  else
    body = (
      <div className="space-y-3">
        <p className="text-sm text-fg-2">{t('stepUp.socialHint', { name: tp(method) })}</p>
        {method === 'google' && (
          <GoogleCredentialButton
            label={tp('google')}
            text="signin_with"
            busy={busy}
            onCredential={(idToken) => void submit({ method: 'google', idToken })}
            onError={(e) => setError(toMessage(e))}
          />
        )}
        {method === 'apple' && (
          <AppleCredentialButton
            label={tp('apple')}
            busy={busy}
            onCredential={(b: AppleLogin) =>
              void submit({
                method: 'apple',
                identityToken: b.identityToken,
                ...(b.nonce ? { nonce: b.nonce } : {}),
              })
            }
            onError={(e) => setError(toMessage(e))}
          />
        )}
        {method === 'telegram' && (
          <TelegramCredentialButton
            label={tp('telegram')}
            busy={busy}
            onCredential={(data: TelegramLogin) => void submit({ method: 'telegram', data })}
          />
        )}
      </div>
    );

  return (
    <Modal open={open} onClose={onCancel} title={t('stepUp.title')} description={t('stepUp.hint')}>
      <div className="mt-5 space-y-4">
        {methods.length > 1 && (
          <Tabs
            idBase={tabsId}
            label={t('stepUp.methods')}
            value={method!}
            onChange={(m) => {
              setPicked(m);
              setError(null);
              setCode('');
            }}
            items={methods.map((m) => ({ value: m, label: label(m) }))}
          />
        )}
        <div
          role={methods.length > 1 ? 'tabpanel' : undefined}
          id={method ? `${tabsId}-panel-${method}` : undefined}
          aria-labelledby={methods.length > 1 && method ? `${tabsId}-tab-${method}` : undefined}
        >
          {body}
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

/**
 * Sezgir amal o'ramasi: amal `STEP_UP_REQUIRED` bilan rad etilsa — qayta tasdiqlash oynasi, muvaffaqiyatdan keyin
 * amal takrorlanadi (provayder tokeni / SMS kodi qayta so'ralmaydi). Oyna yopilsa — `StepUpCancelled`.
 */
function useStepUp(identities: IdentityInfo[]) {
  const [state, setState] = useState<{ open: boolean; key: number }>({ open: false, key: 0 });
  const pending = useRef<{ resolve(): void; reject(e: unknown): void } | null>(null);
  const guard = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (!isStepUpError(e)) throw e;
      await new Promise<void>((resolve, reject) => {
        pending.current = { resolve, reject };
        setState((s) => ({ open: true, key: s.key + 1 }));
      });
      return fn();
    }
  }, []);
  const close = (ok: boolean) => {
    setState((s) => ({ ...s, open: false }));
    const p = pending.current;
    pending.current = null;
    if (ok) p?.resolve();
    else p?.reject(new StepUpCancelled());
  };
  const dialog = (
    <StepUpDialog
      key={state.key}
      open={state.open}
      identities={identities}
      forceTotp={false}
      onDone={() => close(true)}
      onCancel={() => close(false)}
    />
  );
  return { guard, dialog, active: state.open };
}

// ------------------------------------------------------------------ Bog'lash oynalari

function LinkPhoneDialog({
  open,
  onClose,
  guard,
  onLinked,
}: {
  open: boolean;
  onClose(): void;
  guard: <T>(fn: () => Promise<T>) => Promise<T>;
  onLinked(list: IdentityInfo[]): void;
}) {
  const t = useTranslations('settings.loginMethods');
  const tAuth = useTranslations('auth');
  const toMessage = useErrorMessage();
  const [digits, setDigits] = useState('');
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phoneId = useId();
  const phone = `+998${digits}`;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof StepUpCancelled)) setError(toMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const request = () =>
    run(async () => {
      await guard(() => api.auth.linkPhoneRequest(phone));
      setStep('code');
      setCode('');
    });
  const verify = (c: string) =>
    run(async () => {
      onLinked(await guard(() => api.auth.linkPhoneVerify({ phone, code: c })));
    });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('linkNamed', { name: t('provider.phone') })}
      description={
        step === 'phone'
          ? t('phoneHint')
          : t('codeSentTo', { phone: `+998 ${formatLocal(digits)}` })
      }
    >
      {step === 'phone' ? (
        <form
          className="mt-5 space-y-4"
          noValidate
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (digits.length === 9) void request();
          }}
        >
          <label htmlFor={phoneId} className="block text-sm font-medium text-fg-2">
            {tAuth('phone')}
          </label>
          <div className="flex h-11 w-full items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] focus-within:border-accent">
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
              onChange={(e) => {
                let d = e.target.value.replace(/\D/g, '');
                if (d.startsWith('998') && d.length > 9) d = d.slice(3);
                setDigits(d.slice(0, 9));
              }}
              className="h-full min-w-0 flex-1 bg-transparent pr-4 text-base tracking-wide outline-none placeholder:text-fg-3"
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" loading={busy} disabled={digits.length < 9}>
            {t('sendCode')}
          </Button>
        </form>
      ) : (
        <div className="mt-5 space-y-4">
          <OtpInput
            value={code}
            onChange={setCode}
            onComplete={(c) => void verify(c)}
            disabled={busy}
            invalid={Boolean(error)}
          />
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button
            className="w-full"
            loading={busy}
            disabled={code.length < 6}
            onClick={() => void verify(code)}
          >
            {t('verify')}
          </Button>
          <Button variant="ghost" size="sm" className="w-full" onClick={() => setStep('phone')}>
            {t('changeNumber')}
          </Button>
        </div>
      )}
    </Modal>
  );
}

function LinkEmailDialog({
  open,
  onClose,
  guard,
  onLinked,
}: {
  open: boolean;
  onClose(): void;
  guard: <T>(fn: () => Promise<T>) => Promise<T>;
  onLinked(list: IdentityInfo[], email: string): void;
}) {
  const t = useTranslations('settings.loginMethods');
  const tAuth = useTranslations('auth');
  const toMessage = useErrorMessage();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = { e: useId(), p: useId() };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = linkEmailSchema.safeParse({ email, password });
    if (!parsed.success) return setError(t('emailInvalid'));
    setBusy(true);
    setError(null);
    try {
      onLinked(await guard(() => api.auth.linkEmail(parsed.data)), parsed.data.email);
    } catch (err) {
      if (!(err instanceof StepUpCancelled)) setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('linkNamed', { name: t('provider.email') })}
      description={t('emailHint')}
    >
      <form onSubmit={(e) => void submit(e)} className="mt-5 space-y-3" noValidate>
        <label htmlFor={ids.e} className="block text-sm font-medium text-fg-2">
          {tAuth('email')}
        </label>
        <input
          id={ids.e}
          type="email"
          autoComplete="email"
          data-autofocus
          value={email}
          onChange={(e) => setEmail(e.target.value.trim())}
          className={inputClass}
        />
        <label htmlFor={ids.p} className="block text-sm font-medium text-fg-2">
          {t('password')}
        </label>
        <input
          id={ids.p}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputClass}
        />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" loading={busy}>
          {t('link')}
        </Button>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ Ro'yxat

function IdentityRow({
  identity,
  unlinkable,
  busy,
  onUnlink,
}: {
  identity: IdentityInfo;
  unlinkable: boolean;
  busy: boolean;
  onUnlink(): void;
}) {
  const t = useTranslations('settings.loginMethods');
  const locale = useLocale() as Locale;
  const name = t(`provider.${identity.provider}`);
  const hintId = useId();
  const detail = identity.privateRelay ? t('privateRelay') : (identity.detail ?? null);
  const unverified = identity.verified === false;
  return (
    <li className="flex items-start gap-3 py-3" data-testid={`identity-${identity.provider}`}>
      <ProviderIcon provider={identity.provider} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 font-medium">
          <span>{name}</span>
          {unverified && (
            <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-bold text-amber-300">
              {t('unverified')}
            </span>
          )}
        </p>
        {detail && <p className="break-words text-sm text-fg-2">{detail}</p>}
        <p className="text-xs text-fg-3">
          {t('linkedOn', { date: formatDate(identity.createdAt, locale) })}
        </p>
        {unverified && <p className="mt-1 text-xs text-amber-200/80">{t('unverifiedHint')}</p>}
        {!unlinkable && (
          <p id={hintId} className="mt-1 text-xs text-fg-3">
            {t('lastMethod')}
          </p>
        )}
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0 text-danger hover:text-danger"
        disabled={!unlinkable}
        loading={busy}
        aria-describedby={!unlinkable ? hintId : undefined}
        aria-label={t('unlinkNamed', { name })}
        onClick={onUnlink}
      >
        {t('unlink')}
      </Button>
    </li>
  );
}

/** Sozlamalar → Kirish usullari: bog'langan usullar, yangi usul bog'lash, uzish (step-up bilan). */
export function LoginMethodsSection() {
  const t = useTranslations('settings.loginMethods');
  const toMessage = useErrorMessage();
  const user = useAuth((s) => s.user);
  const qc = useQueryClient();
  const titleId = useId();
  const query = useQuery({
    queryKey: qk.identities,
    queryFn: () => api.auth.identities(),
    enabled: Boolean(user),
  });
  const list = query.data ?? [];
  const { guard, dialog, active: stepUpOpen } = useStepUp(list);
  const [open, setOpen] = useState<'phone' | 'email' | null>(null);
  const [confirm, setConfirm] = useState<IdentityInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const available = availableProviders();

  const apply = (next: IdentityInfo[]) => qc.setQueryData(qk.identities, next);
  const fail = (e: unknown) => {
    if (!(e instanceof StepUpCancelled)) toast({ message: toMessage(e), tone: 'error' });
  };
  const linked = (provider: AuthProvider) => (next: IdentityInfo[]) => {
    apply(next);
    toast({ message: t('linked', { name: t(`provider.${provider}`) }) });
  };
  const linkSocial =
    <C,>(provider: SocialProvider, fn: (c: C) => Promise<IdentityInfo[]>) =>
    (c: C) => {
      setBusy(provider);
      guard(() => fn(c))
        .then(linked(provider), fail)
        .finally(() => setBusy(null));
    };
  const unlink = (identity: IdentityInfo) => {
    setConfirm(null);
    setBusy(identity.id);
    guard(() => api.auth.unlinkIdentity(identity.id))
      .then((next) => {
        apply(next);
        toast({ message: t('unlinked', { name: t(`provider.${identity.provider}`) }) });
      }, fail)
      .finally(() => setBusy(null));
  };

  if (!user) return null;
  const missing = missingProviders(list, available);
  return (
    <section
      aria-labelledby={titleId}
      className="rounded-2xl border border-white/[0.06] bg-surface p-5 md:p-6"
      data-testid="login-methods"
    >
      <h2 id={titleId} className="mb-1 text-lg font-bold">
        {t('title')}
      </h2>
      <p className="mb-3 text-sm text-fg-2">{t('hint')}</p>
      {query.isLoading ? (
        <div className="space-y-2" aria-busy>
          {[0, 1].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-xl bg-white/[0.04]" />
          ))}
        </div>
      ) : query.isError ? (
        <p role="alert" className="text-sm text-danger">
          {toMessage(query.error)}
        </p>
      ) : (
        <ul className="divide-y divide-white/[0.06]" aria-label={t('title')}>
          {[...list]
            .sort((a, b) => PROVIDER_ORDER.indexOf(a.provider) - PROVIDER_ORDER.indexOf(b.provider))
            .map((i) => (
              <IdentityRow
                key={i.id}
                identity={i}
                unlinkable={canUnlink(list, i.id)}
                busy={busy === i.id}
                onUnlink={() => setConfirm(i)}
              />
            ))}
        </ul>
      )}

      {query.isSuccess && (
        <div className="mt-5">
          <h3 className="mb-3 text-sm font-semibold text-fg-2">{t('addTitle')}</h3>
          {missing.length === 0 ? (
            <p className="text-sm text-fg-3">{t('allLinked')}</p>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {missing.map((p) => {
                const label = t('linkNamed', { name: t(`provider.${p}`) });
                if (p === 'phone' || p === 'email')
                  return (
                    <ProviderButton
                      key={p}
                      icon={
                        p === 'phone' ? (
                          <Smartphone className="size-5" aria-hidden />
                        ) : (
                          <Mail className="size-5" aria-hidden />
                        )
                      }
                      onClick={() => setOpen(p)}
                    >
                      {label}
                    </ProviderButton>
                  );
                if (p === 'google')
                  return (
                    <GoogleCredentialButton
                      key={p}
                      label={label}
                      text="signin_with"
                      busy={busy === 'google'}
                      onCredential={linkSocial('google', (idToken: string) =>
                        api.auth.linkGoogle({ idToken }),
                      )}
                      onError={fail}
                    />
                  );
                if (p === 'apple')
                  return (
                    <AppleCredentialButton
                      key={p}
                      label={label}
                      busy={busy === 'apple'}
                      onCredential={linkSocial('apple', (b: AppleLogin) => api.auth.linkApple(b))}
                      onError={fail}
                    />
                  );
                return (
                  <TelegramCredentialButton
                    key={p}
                    label={label}
                    busy={busy === 'telegram'}
                    onCredential={linkSocial('telegram', (d: TelegramLogin) =>
                      api.auth.linkTelegram(d),
                    )}
                  />
                );
              })}
            </div>
          )}
        </div>
      )}

      <LinkPhoneDialog
        key={open === 'phone' ? 'phone-open' : 'phone'}
        open={open === 'phone' && !stepUpOpen}
        onClose={() => setOpen(null)}
        guard={guard}
        onLinked={(next) => {
          setOpen(null);
          linked('phone')(next);
        }}
      />
      <LinkEmailDialog
        key={open === 'email' ? 'email-open' : 'email'}
        open={open === 'email' && !stepUpOpen}
        onClose={() => setOpen(null)}
        guard={guard}
        onLinked={(next, email) => {
          setOpen(null);
          apply(next);
          toast({ message: t('emailSent', { email }) });
        }}
      />
      <Modal
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        title={confirm ? t('confirmUnlinkTitle', { name: t(`provider.${confirm.provider}`) }) : ''}
        description={t('confirmUnlinkBody')}
      >
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(null)} data-autofocus>
            {t('cancel')}
          </Button>
          <Button
            className="bg-danger-strong text-white shadow-none hover:brightness-95"
            onClick={() => confirm && unlink(confirm)}
          >
            {t('unlink')}
          </Button>
        </div>
      </Modal>
      {dialog}
    </section>
  );
}
