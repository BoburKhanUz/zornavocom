'use client';

import { type TelegramBotStartResult, telegramBotStartResultSchema } from '@zornavo/shared';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { Button, buttonClass } from '@/components/ui/button';
import { api } from '@/lib/api';
import { MOCK_OTP_CODE } from '@/lib/api/mock/constants';
import type { AuthSession } from '@/lib/api/schemas';
import { getRuntimeConfig } from '@/lib/runtime-config';
import { OtpInput } from './otp-input';
import { TelegramIcon } from './social-buttons';

const KEY = 'zv-telegram-login';
const pendingSchema = telegramBotStartResultSchema.extend({ until: z.number() });

/**
 * Boshlangan kirish shu varaqda (sessionStorage) saqlanadi: telefonda Telegram'ga o'tib qaytganda brauzer sahifani
 * qayta yuklashi mumkin — kod kiritish oynasi yo'qolmasin.
 */
export function savePendingTelegram(p: TelegramBotStartResult | null, now = Date.now()) {
  try {
    if (p)
      sessionStorage.setItem(KEY, JSON.stringify({ ...p, until: now + p.expiresInSec * 1000 }));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Xotira yopiq (maxfiy rejim) — oqim baribir ishlaydi, faqat qayta yuklashda boshidan.
  }
}
export function loadPendingTelegram(now = Date.now()): TelegramBotStartResult | null {
  try {
    const p = pendingSchema.safeParse(JSON.parse(sessionStorage.getItem(KEY) ?? 'null'));
    return p.success && p.data.until > now ? p.data : null;
  } catch {
    return null;
  }
}

/** Telegram bot orqali kirish: botni ochish → kodni shu yerga yozish. */
export function TelegramFlow({
  pending,
  onRestart,
  onBack,
  onSuccess,
  toMessage,
}: {
  pending: TelegramBotStartResult;
  onRestart(): Promise<void>;
  onBack(): void;
  onSuccess(s: AuthSession): void;
  toMessage(e: unknown): string;
}) {
  const t = useTranslations('auth');
  const codeLabelId = useId();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(toMessage(e));
    } finally {
      setCode('');
      setBusy(false);
    }
  };
  const verify = (value: string) =>
    run(async () => {
      const s = await api.auth.telegramBotVerify({ requestId: pending.requestId, code: value });
      savePendingTelegram(null);
      onSuccess(s);
    });

  return (
    <form
      className="space-y-5"
      noValidate
      data-testid="telegram-flow"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (code.length === 6) void verify(code);
      }}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={t('telegramFlow.back')}
          className="-ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-fg-2 hover:bg-white/8 hover:text-fg"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </button>
        <h2 className="text-lg font-bold">{t('telegramFlow.title')}</h2>
      </div>
      <div className="space-y-3">
        <p className="text-sm text-fg-2">{t('telegramFlow.step1')}</p>
        <a
          href={pending.url}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClass({ size: 'lg', className: 'w-full gap-3' })}
        >
          {TelegramIcon}
          {t('telegramFlow.open')}
        </a>
      </div>
      <div>
        <span id={codeLabelId} className="mb-3 block text-sm text-fg-2">
          {t('telegramFlow.step2')}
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
      <Button
        type="submit"
        variant="outline"
        size="lg"
        className="w-full"
        loading={busy}
        disabled={code.length !== 6}
      >
        {t('verify')}
      </Button>
      <p className="text-center text-sm text-fg-3">
        {t('telegramFlow.noCode')}{' '}
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(onRestart)}
          className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline"
        >
          {t('telegramFlow.restart')}
        </button>
      </p>
      {getRuntimeConfig().useMocks && (
        <p className="rounded-lg bg-accent/10 px-3 py-2 text-center text-xs text-accent">
          {t('mockHint', { code: MOCK_OTP_CODE })}
        </p>
      )}
    </form>
  );
}
