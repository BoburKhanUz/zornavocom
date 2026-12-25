'use client';
import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';
import {
  Button,
  Callout,
  Checkbox,
  Dialog,
  DialogContent,
  formatDateTime,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';

export interface OneTimeSecret {
  /** Kim uchun (masalan, xodim ismi) — faqat ko'rsatish uchun. */
  subject: string;
  token: string;
  expiresAt: string;
}

/**
 * Bir martalik maxfiy qiymatni (xodim 2FA enrolment tokeni) ko'rsatish. Qiymat faqat shu komponent holatida
 * turadi — keshga, URL'ga yoki localStorage'ga yozilmaydi; dialog yopilgach qayta ko'rsatib bo'lmaydi.
 * Tasodifan yopilmasligi uchun Escape va tashqariga bosish o'chirilgan; "Tayyor" faqat nusxa olingach
 * yoki "saqladim" belgilangach faollashadi.
 */
export function OneTimeSecretDialog({
  secret,
  onClose,
}: {
  secret: OneTimeSecret | null;
  onClose: () => void;
}) {
  const { t, locale } = useT();
  const [copied, setCopied] = useState(false);
  const [ack, setAck] = useState(false);
  useEffect(() => {
    setCopied(false);
    setAck(false);
  }, [secret?.token]);
  const copy = async () => {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret.token);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const canClose = copied || ack;
  return (
    <Dialog open={!!secret} onOpenChange={(o) => !o && canClose && onClose()}>
      <DialogContent
        title={
          <span className="inline-flex items-center gap-2">
            <KeyRound className="size-5 text-accent" aria-hidden /> {t('xGaps.secret.title')}
          </span>
        }
        description={secret ? t('xGaps.secret.forUser', { name: secret.subject }) : undefined}
        closeLabel={t('common.close')}
        hideClose={!canClose}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        footer={
          <Button disabled={!canClose} onClick={onClose}>
            {t('xGaps.secret.done')}
          </Button>
        }
      >
        {secret && (
          <div className="flex flex-col gap-4">
            <Callout tone="warning" title={t('xGaps.secret.onceTitle')}>
              {t('xGaps.secret.onceBody')}
            </Callout>
            <div className="flex items-stretch gap-2">
              <code
                data-testid="one-time-secret"
                className="min-w-0 flex-1 select-all break-all rounded-lg border border-line-strong bg-black/40 px-3 py-2.5 font-mono text-sm text-fg"
              >
                {secret.token}
              </code>
              <Button
                variant="secondary"
                onClick={() => void copy()}
                aria-label={t('xGaps.secret.copy')}
              >
                {copied ? <Check /> : <Copy />}{' '}
                <span className="hidden sm:inline">
                  {copied ? t('xGaps.secret.copied') : t('xGaps.secret.copy')}
                </span>
              </Button>
            </div>
            <p className="text-xs text-fg-subtle">
              {t('xGaps.secret.expires', { at: formatDateTime(secret.expiresAt, locale) })}
            </p>
            <p className="text-sm text-fg-muted">{t('xGaps.secret.howTo')}</p>
            <label className="flex items-center gap-2 text-sm text-fg">
              <Checkbox
                checked={ack}
                onCheckedChange={(v) => setAck(v === true)}
                aria-label={t('xGaps.secret.ack')}
              />
              {t('xGaps.secret.ack')}
            </label>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
