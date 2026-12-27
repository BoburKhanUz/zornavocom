'use client';

import { emailChangeSchema, passwordChangeSchema, type SessionInfo } from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe, Laptop, Smartphone } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useErrorMessage } from '@/components/auth/auth-form';
import { Button } from '@/components/ui/button';
import { formatRelative } from '@zornavo/shared';
import { api, isApiError } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';

const inputClass =
  'h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 text-[15px] text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent focus:bg-white/[0.07]';

/** User-Agent'dan qisqa nom: "Chrome · macOS" (faqat ko'rsatish uchun, xavfsizlik qarori emas). */
export function describeUserAgent(ua: string | null): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : /okhttp|Dalvik/i.test(ua)
              ? 'Android'
              : /CFNetwork|Darwin/i.test(ua)
                ? 'iOS'
                : null;
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iOS/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : null;
  return [browser, os].filter(Boolean).join(' · ') || null;
}

/** `null` — bir daqiqadan kam (UI `justNow` tarjimasini ko'rsatadi; ba'zi brauzerlarda uz uchun ICU ma'lumoti yo'q). */
function relativeTime(iso: string, locale: string): string | null {
  const diffSec = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 60) return null;
  // O'zbekcha — ICU'siz (@zornavo/shared); 7 kundan eski bo'lsa qisqa sana
  if ((locale === 'uz-Latn' || locale === 'uz-Cyrl') && diffSec < 0)
    return formatRelative(iso, locale);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86_400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  return rtf.format(Math.round(diffSec / 86_400), 'day');
}

function SessionRow({ s, onRevoke, busy }: { s: SessionInfo; onRevoke(): void; busy: boolean }) {
  const t = useTranslations('settings.security');
  const locale = useLocale();
  const Icon =
    s.platform === 'ios' || s.platform === 'android'
      ? Smartphone
      : s.platform === 'web'
        ? Globe
        : Laptop;
  const name = s.deviceName ?? describeUserAgent(s.userAgent) ?? t('unknownDevice');
  const place = [s.city, s.countryCode].filter(Boolean).join(', ');
  return (
    <li className="flex items-center gap-3 py-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-fg-2">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {name}
          {s.current && (
            <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 align-middle text-[11px] font-bold text-accent">
              {t('thisDevice')}
            </span>
          )}
        </p>
        <p className="truncate text-sm text-fg-2">
          {[place, t('lastActive', { time: relativeTime(s.lastUsedAt, locale) ?? t('justNow') })]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      {!s.current && (
        <Button
          variant="ghost"
          size="sm"
          loading={busy}
          onClick={onRevoke}
          aria-label={t('revokeNamed', { name })}
        >
          {t('revoke')}
        </Button>
      )}
    </li>
  );
}

function Collapsible({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group rounded-xl border border-white/[0.06] bg-white/[0.02] open:bg-white/[0.03]">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 font-medium">
        {title}
        <span aria-hidden className="text-fg-3 transition-transform group-open:rotate-90">
          ›
        </span>
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}

function PasswordForm() {
  const t = useTranslations('settings.security');
  const toMessage = useErrorMessage();
  const qc = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = { c: useId(), n: useId() };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const p = passwordChangeSchema.safeParse({ currentPassword: current, newPassword: next });
    if (!p.success) return setError(t('passwordInvalid'));
    setBusy(true);
    try {
      const r = await api.auth.changePassword(p.data);
      toast({ message: t('passwordChanged', { count: r.revoked }) });
      setCurrent('');
      setNext('');
      void qc.invalidateQueries({ queryKey: qk.sessions });
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <label htmlFor={ids.c} className="block text-sm font-medium text-fg-2">
        {t('currentPassword')}
      </label>
      <input
        id={ids.c}
        type="password"
        autoComplete="current-password"
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
        className={inputClass}
      />
      <label htmlFor={ids.n} className="block text-sm font-medium text-fg-2">
        {t('newPassword')}
      </label>
      <input
        id={ids.n}
        type="password"
        autoComplete="new-password"
        value={next}
        onChange={(e) => setNext(e.target.value)}
        className={inputClass}
      />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" loading={busy}>
        {t('changePassword')}
      </Button>
    </form>
  );
}

function EmailForm() {
  const t = useTranslations('settings.security');
  const toMessage = useErrorMessage();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = { e: useId(), p: useId() };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const p = emailChangeSchema.safeParse({ newEmail: email });
    if (!p.success || !password) return setError(t('emailInvalid'));
    setBusy(true);
    try {
      // Email almashtirish — sezgir amal: avval parol bilan qayta tasdiqlash (step-up).
      await api.auth.stepUp({ method: 'password', password });
      await api.auth.requestEmailChange(p.data.newEmail);
      toast({ message: t('emailChangeSent', { email: p.data.newEmail }) });
      setEmail('');
      setPassword('');
    } catch (err) {
      setError(
        isApiError(err) && err.code === 'STEP_UP_REQUIRES_TOTP' ? t('needsTotp') : toMessage(err),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <label htmlFor={ids.e} className="block text-sm font-medium text-fg-2">
        {t('newEmail')}
      </label>
      <input
        id={ids.e}
        type="email"
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value.trim())}
        className={inputClass}
      />
      <label htmlFor={ids.p} className="block text-sm font-medium text-fg-2">
        {t('currentPassword')}
      </label>
      <input
        id={ids.p}
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className={inputClass}
      />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" loading={busy}>
        {t('changeEmail')}
      </Button>
    </form>
  );
}

/** Sozlamalar → Xavfsizlik: faol qurilmalar, chiqish, parol va emailni almashtirish. */
export function SecuritySection() {
  const t = useTranslations('settings.security');
  const toMessage = useErrorMessage();
  const user = useAuth((s) => s.user);
  const router = useRouter();
  const qc = useQueryClient();
  const titleId = useId();
  const sessions = useQuery({
    queryKey: qk.sessions,
    queryFn: () => api.auth.sessions(),
    enabled: Boolean(user),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.auth.revokeSession(id),
    onSuccess: () => {
      toast({ message: t('revoked') });
      void qc.invalidateQueries({ queryKey: qk.sessions });
    },
    onError: (e) => toast({ message: toMessage(e), tone: 'error' }),
  });
  const others = useMutation({
    mutationFn: () => api.auth.revokeOtherSessions(),
    onSuccess: (r) => {
      toast({ message: t('othersRevoked', { count: r.revoked }) });
      void qc.invalidateQueries({ queryKey: qk.sessions });
    },
    onError: (e) => toast({ message: toMessage(e), tone: 'error' }),
  });
  const everywhere = useMutation({
    mutationFn: () => api.auth.logoutAll(),
    onSuccess: () => {
      useAuth.setState({ user: null, status: 'anonymous' });
      qc.clear();
      toast({ message: t('loggedOutEverywhere') });
      router.replace('/');
    },
    onError: (e) => toast({ message: toMessage(e), tone: 'error' }),
  });
  if (!user) return null;
  const list = sessions.data ?? [];
  return (
    <section
      aria-labelledby={titleId}
      className="rounded-2xl border border-white/[0.06] bg-surface p-5 md:p-6"
    >
      <h2 id={titleId} className="mb-1 text-lg font-bold">
        {t('title')}
      </h2>
      <p className="mb-3 text-sm text-fg-2">{t('sessionsHint')}</p>
      {sessions.isLoading ? (
        <div className="space-y-2" aria-busy>
          {[0, 1].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-white/[0.04]" />
          ))}
        </div>
      ) : sessions.isError ? (
        <p role="alert" className="text-sm text-danger">
          {toMessage(sessions.error)}
        </p>
      ) : (
        <ul className="divide-y divide-white/[0.06]" aria-label={t('sessions')}>
          {list.map((s) => (
            <SessionRow
              key={s.id}
              s={s}
              busy={revoke.isPending && revoke.variables === s.id}
              onRevoke={() => revoke.mutate(s.id)}
            />
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          loading={others.isPending}
          disabled={list.length < 2}
          onClick={() => others.mutate()}
        >
          {t('revokeOthers')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className={cn('text-danger hover:text-danger')}
          loading={everywhere.isPending}
          onClick={() => everywhere.mutate()}
        >
          {t('logoutAll')}
        </Button>
      </div>
      {user.email && (
        <div className="mt-5 space-y-2">
          <Collapsible title={t('changePassword')}>
            <PasswordForm />
          </Collapsible>
          <Collapsible title={t('changeEmail')}>
            <EmailForm />
          </Collapsible>
        </div>
      )}
    </section>
  );
}
