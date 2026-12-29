'use client';

import {
  REPORT_REASONS_BY_TARGET,
  type ReportableTarget,
  type ReportReason,
} from '@zornavo/shared';
import { Flag } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/components/auth/error-message';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Modal } from '@/components/ui/modal';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';
import { accountApi } from './account-api';

/** Kontent ustidan shikoyat oynasi (`POST /reports`): sabab nishon turiga mos ro'yxatdan. */
export function ReportDialog({
  open,
  onClose,
  targetType,
  targetId,
}: {
  open: boolean;
  onClose(): void;
  targetType: ReportableTarget;
  targetId: string;
}) {
  const t = useTranslations('account.report');
  const toMessage = useErrorMessage();
  const reasons = REPORT_REASONS_BY_TARGET[targetType];
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = { group: useId(), details: useId() };
  const close = () => {
    setReason(null);
    setDetails('');
    setError(null);
    onClose();
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reason) return;
    if (reason === 'other' && !details.trim()) return setError(t('detailsRequired'));
    setBusy(true);
    setError(null);
    try {
      const r = await accountApi().report({
        targetType,
        targetId,
        reason,
        details: details.trim() || undefined,
      });
      toast({ message: r.created ? t('sent') : t('already') });
      close();
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={close} title={t(`title.${targetType}`)} description={t('subtitle')}>
      <form onSubmit={submit} className="mt-5 space-y-4" data-testid="report-form">
        <fieldset>
          <legend id={ids.group} className="mb-2 text-sm font-medium text-fg-2">
            {t('reason')}
          </legend>
          <div role="radiogroup" aria-labelledby={ids.group} className="space-y-1.5">
            {reasons.map((r) => (
              <label
                key={r}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-2.5 text-[15px] transition-colors',
                  reason === r
                    ? 'border-accent bg-accent/10'
                    : 'border-white/10 hover:border-white/25',
                )}
              >
                <input
                  type="radio"
                  name="reason"
                  value={r}
                  checked={reason === r}
                  onChange={() => setReason(r)}
                  className="size-4 accent-[var(--color-accent,#facc15)]"
                />
                {t(`reasons.${r}`)}
              </label>
            ))}
          </div>
        </fieldset>
        {reason === 'copyright' && (
          <p className="text-xs">
            <Link href="/copyright" className="text-accent underline-offset-4 hover:underline">
              {t('copyrightHint')}
            </Link>
          </p>
        )}
        <div>
          <label htmlFor={ids.details} className="mb-1.5 block text-sm font-medium text-fg-2">
            {t('details')}
          </label>
          <textarea
            id={ids.details}
            rows={3}
            maxLength={2000}
            value={details}
            placeholder={t('detailsPlaceholder')}
            onChange={(e) => setDetails(e.target.value)}
            className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-base outline-none placeholder:text-fg-3 focus:border-accent"
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>
            {t('cancel')}
          </Button>
          <Button type="submit" loading={busy} disabled={!reason}>
            {t('submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Bayroqcha tugma: kirmagan bo'lsa — kirish oynasi, aks holda shikoyat oynasi. */
export function ReportButton({
  targetType,
  targetId,
  size = 'lg',
  className,
}: {
  targetType: ReportableTarget;
  targetId: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const t = useTranslations('account.report');
  const user = useAuth((s) => s.user);
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton
        label={t('action')}
        size={size}
        className={className}
        data-testid="report-button"
        onClick={() => (user ? setOpen(true) : useUi.getState().openLogin('generic'))}
      >
        <Flag className="size-5" aria-hidden />
      </IconButton>
      {user && (
        <ReportDialog
          open={open}
          onClose={() => setOpen(false)}
          targetType={targetType}
          targetId={targetId}
        />
      )}
    </>
  );
}
