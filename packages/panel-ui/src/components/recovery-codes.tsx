'use client';
import { useCallback, useEffect, useId, useState } from 'react';
import { Copy, Download, KeyRound, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  RECOVERY_CODE_RE,
  recoveryCodesFileText,
  type Locale,
  type MfaRecoveryStatus,
} from '@zornavo/shared';
import { useI18n } from '../i18n/provider';
import { downloadBlob } from '../lib/csv';
import { formatDateTime } from '../lib/format';
import { Button } from './button';
import { Callout } from './states';
import { Checkbox } from './checkbox';
import { OtpInput } from './otp-input';
import { toast } from 'sonner';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** Kiritilgan zaxira kod → `abcd-efgh` (registr, bo'shliq va chiziqcha e'tiborsiz); format noto'g'ri bo'lsa null. */
export function normalizeRecoveryCode(input: string): string | null {
  const raw = input.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (raw.length !== 8) return null;
  const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
  return RECOVERY_CODE_RE.test(code) ? code : null;
}

/** Qolgan kodlar holati: `empty` (0), `low` (chegaradan kam), `ok`; 2FA yoki to'plam yo'q bo'lsa — `none`. */
export function recoveryLevel(
  s: Pick<MfaRecoveryStatus, 'mfaEnabled' | 'remaining' | 'total' | 'lowThreshold'>,
): 'none' | 'empty' | 'low' | 'ok' {
  if (!s.mfaEnabled || s.total === 0) return 'none';
  if (s.remaining === 0) return 'empty';
  return s.remaining < s.lowThreshold ? 'low' : 'ok';
}

/**
 * Yangi zaxira kodlar — FAQAT bir marta ko'rsatiladi: nusxalash, `.txt` yuklab olish va "saqladim" tasdig'i
 * (tasdiqlanmaguncha "Tayyor" o'chiq). Fayl formati `@zornavo/shared` `recoveryCodesFileText`.
 */
export function RecoveryCodesList({
  codes,
  product,
  onDone,
}: {
  codes: readonly string[];
  product: string;
  onDone?: () => void;
}) {
  const { t } = useI18n() as unknown as { t: T };
  const [saved, setSaved] = useState(false);
  const checkId = useId();
  const text = () => recoveryCodesFileText(codes, t('mfaRecovery.fileHeader', { product }));
  return (
    <Callout tone="warning" icon={<KeyRound />} title={t('mfaRecovery.showOnceTitle')}>
      <p>{t('mfaRecovery.showOnceBody')}</p>
      <ol
        className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-sm text-fg sm:grid-cols-2"
        data-testid="recovery-codes"
      >
        {codes.map((c) => (
          <li key={c} className="rounded bg-white/5 px-2 py-1 tracking-wider">
            {c}
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={() =>
            void navigator.clipboard
              ?.writeText(codes.join('\n'))
              .then(() => toast.success(t('mfaRecovery.copied')))
              .catch(() => undefined)
          }
        >
          <Copy /> {t('mfaRecovery.copyAll')}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() =>
            downloadBlob(
              `zornavo-${product.toLowerCase()}-recovery-codes.txt`,
              new Blob([text()], { type: 'text/plain;charset=utf-8' }),
            )
          }
        >
          <Download /> {t('mfaRecovery.download')}
        </Button>
      </div>
      {onDone && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <label htmlFor={checkId} className="flex items-center gap-2 text-sm text-fg">
            <Checkbox id={checkId} checked={saved} onCheckedChange={(v) => setSaved(v === true)} />
            {t('mfaRecovery.savedConfirm')}
          </label>
          <Button size="sm" disabled={!saved} onClick={onDone}>
            {t('mfaRecovery.done')}
          </Button>
        </div>
      )}
    </Callout>
  );
}

/**
 * Xavfsizlik sahifasi kartasi: qolgan kodlar soni (kam/tugagan bo'lsa ogohlantirish) va qayta yaratish
 * (step-up — chaqiruvchi `regenerate` ichida `useStepUp` orqali so'raydi; server ham `@StepUp` bilan tekshiradi).
 */
export function RecoveryCodesCard({
  load,
  regenerate,
  product,
  locale,
}: {
  load: () => Promise<MfaRecoveryStatus>;
  /** Yangi kodlar; `null` — foydalanuvchi step-up'ni bekor qildi. */
  regenerate: () => Promise<string[] | null>;
  product: string;
  locale: Locale;
}) {
  const { t } = useI18n() as unknown as { t: T };
  const [status, setStatus] = useState<MfaRecoveryStatus | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => load().then(setStatus, () => setStatus(null)), [load]);
  useEffect(() => void refresh(), [refresh]);

  const run = async () => {
    setBusy(true);
    try {
      const next = await regenerate();
      if (next) {
        setCodes(next);
        toast.success(t('mfaRecovery.regenerated'));
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  if (!status) return null;
  const level = recoveryLevel(status);
  return (
    <div
      className="flex flex-col gap-3 rounded-lg border border-line p-4"
      data-testid="recovery-codes-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-medium text-fg">
            <KeyRound className="size-4 text-accent" aria-hidden /> {t('mfaRecovery.title')}
          </p>
          <p className="mt-1 text-sm text-fg-muted">
            {status.mfaEnabled ? t('mfaRecovery.body') : t('mfaRecovery.mfaOff')}
          </p>
          {status.mfaEnabled && (
            <p className="mt-1 text-sm text-fg" data-testid="recovery-remaining">
              {status.total
                ? t('mfaRecovery.remaining', { count: status.remaining, total: status.total })
                : t('mfaRecovery.none')}
              {status.generatedAt && (
                <span className="text-fg-subtle">
                  {' '}
                  ·{' '}
                  {t('mfaRecovery.generatedAt', {
                    date: formatDateTime(status.generatedAt, locale),
                  })}
                </span>
              )}
            </p>
          )}
        </div>
        {status.mfaEnabled && (
          <Button size="sm" variant="secondary" loading={busy} onClick={() => void run()}>
            <RefreshCw /> {status.total ? t('mfaRecovery.regenerate') : t('mfaRecovery.generate')}
          </Button>
        )}
      </div>
      {(level === 'low' || level === 'empty') && (
        <Callout tone={level === 'empty' ? 'danger' : 'warning'} icon={<ShieldAlert />}>
          {level === 'empty'
            ? t('mfaRecovery.empty')
            : t('mfaRecovery.low', { count: status.remaining })}
        </Callout>
      )}
      {status.mfaEnabled && status.total > 0 && (
        <p className="text-xs text-fg-subtle">{t('mfaRecovery.regenerateHint')}</p>
      )}
      {codes && <RecoveryCodesList codes={codes} product={product} onDone={() => setCodes(null)} />}
    </div>
  );
}

/**
 * Kirishning 2FA bosqichi: autentifikator kodi (6 raqam) yoki zaxira kod (`abcd-efgh`) — rejimni almashtirish tugmasi bilan.
 * `onSubmit` normallashtirilgan kodni oladi (API `POST /auth/mfa/verify` ikkalasini ham qabul qiladi).
 */
export function MfaCodeEntry({
  onSubmit,
  busy,
  error,
  label,
  autoFocus,
}: {
  onSubmit: (code: string) => void;
  busy?: boolean;
  error?: string | null;
  label: string;
  autoFocus?: boolean;
}) {
  const { t } = useI18n() as unknown as { t: T };
  const [mode, setMode] = useState<'totp' | 'recovery'>('totp');
  const [code, setCode] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const inputId = useId();
  useEffect(() => {
    if (error) setCode('');
  }, [error]);
  const submitRecovery = () => {
    const normalized = normalizeRecoveryCode(code);
    if (!normalized) return setLocalError(t('mfaRecovery.invalidFormat'));
    setLocalError(null);
    onSubmit(normalized);
  };
  const shown = localError ?? error;
  return (
    <div className="flex flex-col gap-4">
      {mode === 'totp' ? (
        <OtpInput
          value={code}
          onChange={setCode}
          label={label}
          autoFocus={autoFocus}
          invalid={!!error}
          disabled={busy}
          onComplete={(v) => onSubmit(v)}
        />
      ) : (
        <div className="flex flex-col gap-1.5">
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
            aria-invalid={!!shown || undefined}
            disabled={busy}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitRecovery();
            }}
            className="h-11 rounded-lg border border-line-strong bg-bg-raised px-3 font-mono tracking-wider text-fg outline-none focus:border-accent"
          />
          <p className="text-xs text-fg-subtle">
            {t('mfaRecovery.recoveryHint', { example: 'abcd-efgh' })}
          </p>
        </div>
      )}
      {shown && (
        <p role="alert" className="text-sm text-red-400">
          {shown}
        </p>
      )}
      <Button
        size="lg"
        loading={busy}
        disabled={mode === 'totp' ? code.length !== 6 : !code.trim()}
        onClick={() => (mode === 'totp' ? onSubmit(code) : submitRecovery())}
      >
        {t('common.confirm')}
      </Button>
      <button
        type="button"
        onClick={() => {
          setMode((m) => (m === 'totp' ? 'recovery' : 'totp'));
          setCode('');
          setLocalError(null);
        }}
        className="flex items-center gap-1.5 self-start rounded text-sm text-accent hover:underline"
      >
        <KeyRound className="size-3.5" aria-hidden />{' '}
        {mode === 'totp' ? t('mfaRecovery.useRecovery') : t('mfaRecovery.useTotp')}
      </button>
    </div>
  );
}
