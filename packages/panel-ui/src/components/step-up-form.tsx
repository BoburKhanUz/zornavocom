'use client';
import { useId } from 'react';
import { KeyRound } from 'lucide-react';
import { useI18n } from '../i18n/provider';
import { OtpInput } from './otp-input';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** Step-up dialogi kiritish rejimi: asosiy omil (TOTP/SMS, 6 raqam) yoki 2FA zaxira (tiklash) kodi. */
export type StepUpEntryMode = 'code' | 'recovery';

/** `password` — akkauntda 2FA yoqilmagan (admin panel). */
export type StepUpMethod = 'totp' | 'sms' | 'password';

/**
 * Step-up dialogining tanasi (dialogsiz — test va qayta ishlatish uchun alohida).
 * `canUseRecovery` — 2FA yoqilgan akkaunt: "Tiklash kodi bilan tasdiqlash" havolasi ko'rinadi.
 */
export function StepUpForm({
  method,
  mode,
  onModeChange,
  code,
  onCodeChange,
  onSubmit,
  error,
  busy,
  mock,
  canUseRecovery,
}: {
  method: StepUpMethod;
  mode: StepUpEntryMode;
  onModeChange: (mode: StepUpEntryMode) => void;
  code: string;
  onCodeChange: (code: string) => void;
  onSubmit: (code: string) => void;
  /** Ko'rsatiladigan xato matni (null — xato yo'q). */
  error: string | null;
  busy?: boolean;
  mock?: boolean;
  canUseRecovery?: boolean;
}) {
  const { t } = useI18n() as unknown as { t: T };
  const inputId = useId();
  const hintId = useId();
  const recovery = mode === 'recovery' && canUseRecovery;
  return (
    <div className="flex flex-col items-center gap-3 py-2">
      {recovery ? (
        <div className="flex w-full flex-col gap-1.5" data-testid="step-up-recovery">
          <label htmlFor={inputId} className="text-sm font-medium text-fg">
            {t('mfaRecovery.recoveryLabel')}
          </label>
          <input
            id={inputId}
            value={code}
            autoFocus
            autoComplete="one-time-code"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={20}
            placeholder="abcd-efgh"
            aria-invalid={!!error || undefined}
            aria-describedby={hintId}
            disabled={busy}
            onChange={(e) => onCodeChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onSubmit(code);
              }
            }}
            className="h-11 rounded-lg border border-line-strong bg-bg-raised px-3 font-mono tracking-wider text-fg outline-none focus:border-accent aria-[invalid=true]:border-danger"
          />
          <p id={hintId} className="text-xs text-fg-subtle">
            {t('mfaRecovery.recoveryHint', { example: 'abcd-efgh' })}
          </p>
        </div>
      ) : method === 'password' ? (
        <div className="flex w-full flex-col gap-1.5">
          <label htmlFor={inputId} className="text-sm font-medium text-fg">
            {t('stepUp.password')}
          </label>
          <input
            id={inputId}
            type="password"
            value={code}
            autoFocus
            autoComplete="current-password"
            maxLength={128}
            aria-invalid={!!error || undefined}
            disabled={busy}
            onChange={(e) => onCodeChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onSubmit(code);
              }
            }}
            className="h-11 rounded-lg border border-line-strong bg-bg-raised px-3 text-fg outline-none focus:border-accent aria-[invalid=true]:border-danger"
          />
        </div>
      ) : (
        <OtpInput
          value={code}
          onChange={onCodeChange}
          label={t('stepUp.code')}
          autoFocus
          invalid={!!error}
          onComplete={(v) => onSubmit(v)}
        />
      )}
      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      {mock && (
        <p className="text-xs text-fg-subtle">
          {recovery
            ? t('stepUp.mockHintRecovery')
            : method === 'password'
              ? t('stepUp.mockHintPassword')
              : t('stepUp.mockHint')}
        </p>
      )}
      {canUseRecovery && (
        <button
          type="button"
          data-testid="step-up-toggle"
          onClick={() => onModeChange(recovery ? 'code' : 'recovery')}
          className="flex items-center gap-1.5 self-start rounded text-sm text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          <KeyRound className="size-3.5" aria-hidden />{' '}
          {recovery
            ? method === 'sms'
              ? t('stepUp.useSms')
              : t('stepUp.useTotp')
            : t('stepUp.useRecovery')}
        </button>
      )}
    </div>
  );
}
