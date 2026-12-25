'use client';

import { useQueryClient } from '@tanstack/react-query';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import type { AuthSession } from '@/lib/api/schemas';
import { isValidMfaCode, mfaErrorKey, normalizeMfaCode, type MfaMode } from '@/lib/auth/mfa';
import { MOCK_OTP_CODE } from '@/lib/api/mock/constants';
import { getRuntimeConfig } from '@/lib/runtime-config';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { OtpInput } from './otp-input';

/**
 * SEC2-N01: 2FA tasdiqlash (kirishdan keyin yoki API `403 MFA_REQUIRED` qaytarganda).
 * Autentifikator ilovasidagi 6 raqamli kod yoki bir martalik tiklash kodi → `POST /auth/mfa/verify`.
 */
export function MfaChallenge({
  onDone,
  onCancel,
}: {
  onDone?(s: AuthSession): void;
  onCancel?(): void;
}) {
  const t = useTranslations('mfa');
  const qc = useQueryClient();
  const completeMfa = useAuth((s) => s.completeMfa);
  const cancelMfa = useAuth((s) => s.cancelMfa);
  const [mode, setMode] = useState<MfaMode>('totp');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const labelId = useId();
  const inputId = useId();
  const errorId = useId();

  const submit = async (value = code) => {
    const normalized = normalizeMfaCode(value, mode);
    if (!isValidMfaCode(normalized, mode)) {
      setError(t(mode === 'totp' ? 'errors.totpFormat' : 'errors.recoveryFormat'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const session = await api.auth.verifyMfa(normalized);
      completeMfa(session.user);
      void qc.invalidateQueries();
      onDone?.(session);
    } catch (e) {
      const key = mfaErrorKey(e);
      setError(t(`errors.${key}`));
      setCode('');
      // Sessiya tugagan (401) — qayta kirish kerak.
      if (key === 'expired') await cancelMfa();
    } finally {
      setBusy(false);
    }
  };

  const switchMode = () => {
    setMode((m) => (m === 'totp' ? 'recovery' : 'totp'));
    setCode('');
    setError(null);
  };

  return (
    <form
      className="space-y-4"
      noValidate
      aria-describedby={error ? errorId : undefined}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
          {mode === 'totp' ? (
            <ShieldCheck className="size-5" aria-hidden />
          ) : (
            <KeyRound className="size-5" aria-hidden />
          )}
        </span>
        <p className="text-sm text-fg-2">{t(mode === 'totp' ? 'totpHint' : 'recoveryHint')}</p>
      </div>
      {mode === 'totp' ? (
        <div>
          <span id={labelId} className="mb-2 block text-sm font-medium text-fg-2">
            {t('totpLabel')}
          </span>
          <OtpInput
            value={code}
            onChange={setCode}
            onComplete={(v) => void submit(v)}
            invalid={Boolean(error)}
            disabled={busy}
            labelledBy={labelId}
          />
        </div>
      ) : (
        <div>
          <label htmlFor={inputId} className="mb-2 block text-sm font-medium text-fg-2">
            {t('recoveryLabel')}
          </label>
          <input
            id={inputId}
            data-autofocus
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="abcd-efgh"
            maxLength={24}
            aria-invalid={Boolean(error) || undefined}
            className={cn(
              'h-12 w-full rounded-xl border bg-white/[0.04] px-4 font-mono text-base tracking-wider text-fg outline-none placeholder:text-fg-3 focus:border-accent',
              error ? 'border-danger' : 'border-white/10',
            )}
          />
        </div>
      )}
      <p
        id={errorId}
        role="alert"
        aria-live="assertive"
        className={cn('text-sm text-danger', !error && 'sr-only')}
      >
        {error ?? ''}
      </p>
      <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!code}>
        {t('verify')}
      </Button>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <button
          type="button"
          onClick={switchMode}
          className="font-semibold text-accent hover:underline"
        >
          {t(mode === 'totp' ? 'useRecovery' : 'useTotp')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            await cancelMfa();
            onCancel?.();
          }}
          className="text-fg-3 hover:text-fg"
        >
          {t('cancel')}
        </button>
      </div>
      {getRuntimeConfig().useMocks && (
        <p className="rounded-lg bg-accent/10 px-3 py-2 text-center text-xs text-accent">
          {t('mockHint', { code: MOCK_OTP_CODE, recovery: 'demo-code' })}
        </p>
      )}
    </form>
  );
}
