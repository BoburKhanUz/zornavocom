'use client';

import {
  USERNAME_MAX_LENGTH,
  normalizeUsername,
  usernameIssue,
  usernamePath,
  type UsernameAvailability,
} from '@zornavo/shared';
import { AtSign, Check, Copy, ExternalLink, Loader2, X } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useErrorMessage } from '@/components/auth/auth-form';
import { Button, buttonClass } from '@/components/ui/button';
import { api } from '@/lib/api';
import { isApiError } from '@/lib/api/errors';
import { formatDate } from '@/lib/utils/format';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';

const CHECK_DEBOUNCE_MS = 400;

/** Mahalliy holat: kiritilgan nom → tekshiruv natijasi (server bilan bir xil qoidalar: @zornavo/shared). */
export type UsernameCheckState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'invalid'; code: string }
  | { kind: 'result'; result: UsernameAvailability };

/** Bandlikni so'rashdan oldin — faqat strukturaviy tekshiruv (tarmoqsiz). */
export function localUsernameState(raw: string, current: string | null): UsernameCheckState | null {
  const v = normalizeUsername(raw);
  if (!v || v === current) return { kind: 'idle' };
  const code = usernameIssue(v);
  return code ? { kind: 'invalid', code } : null;
}

/** Sozlamalar → Profil: ommaviy `@username` (jonli bandlik tekshiruvi, cooldown, profil havolasi). */
export function UsernameSection() {
  const t = useTranslations('account.username');
  const v = useTranslations('validationCodes');
  const locale = useLocale();
  const toMessage = useErrorMessage();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const ids = { input: useId(), hint: useId(), status: useId(), title: useId() };
  const status = useQuery({
    queryKey: ['me', 'username'],
    queryFn: () => api.usernames.status(),
    enabled: Boolean(user),
  });
  const current = status.data?.username ?? user?.username ?? null;
  const [value, setValue] = useState(current ?? '');
  const [check, setCheck] = useState<UsernameCheckState>({ kind: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => setValue(current ?? ''), [current]);

  useEffect(() => {
    const local = localUsernameState(value, current);
    if (local) return setCheck(local);
    setCheck({ kind: 'checking' });
    let alive = true;
    const timer = setTimeout(() => {
      api.usernames
        .check(value)
        .then((result) => alive && setCheck({ kind: 'result', result }))
        .catch(() => alive && setCheck({ kind: 'idle' }));
    }, CHECK_DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [value, current]);

  if (!user) return null;
  const s = status.data;
  const locked = Boolean(s?.nextChangeAt);
  const normalized = normalizeUsername(value);
  const canSave = !locked && !saving && check.kind === 'result' && check.result.available;
  const link = current ? usernamePath(current) : null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const next = await api.usernames.set(normalized);
      qc.setQueryData(['me', 'username'], next);
      setUser({ ...user, username: next.username });
      toast({ message: t('saved') });
    } catch (err) {
      if (isApiError(err) && err.code === 'USERNAME_CHANGE_COOLDOWN') void status.refetch();
      setError(toMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    if (!link) return;
    await navigator.clipboard?.writeText(`${window.location.origin}${link}`);
    toast({ message: t('copied') });
  };

  const hint = (() => {
    switch (check.kind) {
      case 'checking':
        return {
          tone: 'text-fg-3',
          icon: <Loader2 className="size-4 animate-spin" aria-hidden />,
          text: t('checking'),
        };
      case 'invalid':
        return {
          tone: 'text-danger',
          icon: <X className="size-4" aria-hidden />,
          text: v(check.code),
        };
      case 'result': {
        const r = check.result;
        if (r.available)
          return {
            tone: 'text-success',
            icon: <Check className="size-4" aria-hidden />,
            text: t('available'),
          };
        const text =
          r.reason === 'invalid' && r.validationCode ? v(r.validationCode) : t(r.reason ?? 'taken');
        return {
          tone: r.reason === 'current' ? 'text-fg-3' : 'text-danger',
          icon: <X className="size-4" aria-hidden />,
          text,
        };
      }
      default:
        return null;
    }
  })();

  return (
    <section
      aria-labelledby={ids.title}
      className="rounded-2xl border border-white/[0.06] bg-surface p-5 md:p-6"
      data-testid="username-section"
    >
      <h2 id={ids.title} className="mb-1 text-lg font-bold">
        {t('title')}
      </h2>
      <p className="mb-4 text-sm text-fg-3">{current ? null : t('notSet')}</p>
      <form onSubmit={save} className="space-y-3" noValidate>
        <label htmlFor={ids.input} className="sr-only">
          {t('label')}
        </label>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="relative">
              <AtSign
                className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-fg-3"
                aria-hidden
              />
              <input
                id={ids.input}
                value={value}
                maxLength={USERNAME_MAX_LENGTH + 1}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                disabled={locked}
                placeholder={t('placeholder', { name: 'aziza.music' })}
                aria-describedby={`${ids.status} ${ids.hint}`}
                aria-invalid={
                  check.kind === 'invalid' ||
                  (check.kind === 'result' &&
                    !check.result.available &&
                    check.result.reason !== 'current')
                }
                onChange={(e) => setValue(e.target.value)}
                className="h-12 w-full rounded-xl border border-white/10 bg-white/[0.04] pl-10 pr-4 text-base outline-none focus:border-accent disabled:opacity-60"
              />
            </div>
            {/* Holat — maydon ostida (mobilda tugmadan oldin) */}
            <p
              id={ids.status}
              aria-live="polite"
              className={`flex min-h-5 items-center gap-1.5 text-sm ${hint?.tone ?? ''}`}
            >
              {hint?.icon}
              {hint?.text}
            </p>
          </div>
          {!locked && (
            <Button type="submit" loading={saving} disabled={!canSave}>
              {t('save')}
            </Button>
          )}
        </div>
        <p id={ids.hint} className="text-xs text-fg-3">
          {t('hint')}{' '}
          {s &&
            (s.cooldownDays > 0
              ? t('rules', { days: s.cooldownDays, count: s.releaseDays })
              : t('rulesNoCooldown', { count: s.releaseDays }))}
        </p>
        {locked && s?.nextChangeAt && (
          <p className="text-sm text-accent" data-testid="username-cooldown">
            {t('cooldown', { date: formatDate(s.nextChangeAt, locale) })}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
      {link && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-white/[0.03] px-4 py-3 text-sm">
          <span className="text-fg-3">{t('profileLink')}:</span>
          <span className="min-w-0 truncate font-medium" dir="ltr">
            zornavo.com{link}
          </span>
          <span className="ml-auto flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void copy()}
              aria-label={t('copyLink')}
              title={t('copyLink')}
            >
              <Copy className="size-4" aria-hidden />
            </Button>
            <Link
              href={link}
              aria-label={t('openProfile')}
              title={t('openProfile')}
              className={buttonClass({ variant: 'ghost', size: 'sm' })}
            >
              <ExternalLink className="size-4" aria-hidden />
            </Link>
          </span>
        </div>
      )}
    </section>
  );
}
