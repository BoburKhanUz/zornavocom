'use client';

import type { AccountDeletionStatus, DataRequestView, ReauthMethod } from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight, Download, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/components/auth/error-message';
import { Section } from '@/components/settings/controls';
import {
  PrivacySection,
  RecommendationsPrivacySection,
  YoutubePrivacySection,
} from '@/components/settings/privacy-section';
import { GuestCard, SettingsPage } from '@/components/settings/settings-shell';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { ErrorState } from '@/components/ui/states';
import { api, isApiError } from '@/lib/api';
import { cn } from '@/lib/utils/cn';
import { formatDate } from '@/lib/utils/format';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';
import { accountApi, isSafeDownloadUrl } from './account-api';

export const accountKeys = {
  dataRequests: ['account', 'data-requests'] as const,
  deletion: ['account', 'deletion'] as const,
  tickets: ['account', 'tickets'] as const,
  ticket: (id: string) => ['account', 'ticket', id] as const,
};

const inputClass =
  'h-12 w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 text-base outline-none focus:border-accent';

function RequestRow({ r }: { r: DataRequestView }) {
  const t = useTranslations('account.privacy');
  const locale = useLocale();
  const toMessage = useErrorMessage();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const { url } = await accountApi().exportDownload(r.id);
      if (isSafeDownloadUrl(url)) window.location.assign(url);
    } catch (e) {
      toast({ message: toMessage(e), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const expired = r.type === 'export' && r.status === 'completed' && !r.downloadReady;
  return (
    <li className="flex flex-wrap items-center gap-3 py-3" data-testid="data-request-row">
      <span className="min-w-0 flex-1 max-sm:basis-full">
        <span className="block font-medium">
          {r.type === 'export' ? t('typeExport') : t('typeDelete')}
        </span>
        <span className="block text-sm text-fg-2">
          {t('requestedAt', { date: formatDate(r.createdAt, locale) })}
          {r.downloadReady && r.expiresAt
            ? ` · ${t('availableUntil', { date: formatDate(r.expiresAt, locale) })}`
            : ''}
        </span>
      </span>
      <span
        className={cn(
          'rounded-full px-2.5 py-0.5 text-xs font-semibold',
          r.status === 'completed' && !expired
            ? 'bg-accent/15 text-accent'
            : 'bg-white/10 text-fg-2',
        )}
      >
        {expired ? t('expired') : t(`status.${r.status}`)}
      </span>
      {r.downloadReady && (
        <Button size="sm" onClick={() => void download()} loading={busy}>
          <Download className="size-4" aria-hidden />
          {t('download')}
        </Button>
      )}
    </li>
  );
}

/** Qayta tasdiqlash bosqichi: usulga qarab parol / SMS / TOTP yoki qayta kirish. */
function Reauth({ methods, onDone }: { methods: ReauthMethod[]; onDone(): void }) {
  const t = useTranslations('account.privacy');
  const toMessage = useErrorMessage();
  const logout = useAuth((s) => s.logout);
  const [method, setMethod] = useState<ReauthMethod>(methods[0] ?? 'relogin');
  const [value, setValue] = useState('');
  const [smsSent, setSmsSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  if (method === 'relogin')
    return (
      <div className="mt-5 space-y-4">
        <p className="text-sm text-fg-2">{t('reauthRelogin')}</p>
        <Button
          onClick={async () => {
            await logout();
            useUi.getState().openLogin('generic');
          }}
        >
          {t('reauthReloginAction')}
        </Button>
      </div>
    );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (method === 'password') await api.auth.stepUp({ method: 'password', password: value });
      else if (method === 'sms') await api.auth.stepUp({ method: 'sms', code: value.trim() });
      else await api.auth.stepUp({ method: 'totp', code: value.trim() });
      onDone();
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const sendSms = async () => {
    setBusy(true);
    try {
      await accountApi().sendStepUpSms();
      setSmsSent(true);
      toast({ message: t('reauthSmsSent') });
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const label =
    method === 'password'
      ? t('reauthPassword')
      : method === 'sms'
        ? t('reauthSms')
        : t('reauthTotp');
  return (
    <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
      {methods.length > 1 && (
        <div role="radiogroup" aria-label={t('reauthTitle')} className="flex gap-2">
          {methods
            .filter((m): m is 'password' | 'sms' => m === 'password' || m === 'sms')
            .map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={method === m}
                onClick={() => {
                  setMethod(m);
                  setValue('');
                  setError(null);
                }}
                className={cn(
                  'h-9 rounded-full border px-4 text-sm font-medium',
                  method === m
                    ? 'border-accent bg-accent/10 text-fg'
                    : 'border-white/15 text-fg-2 hover:border-white/30',
                )}
              >
                {t(`useMethod.${m}`)}
              </button>
            ))}
        </div>
      )}
      <label htmlFor={id} className="block text-sm font-medium text-fg-2">
        {label}
      </label>
      {method === 'sms' && !smsSent ? (
        <Button variant="outline" onClick={() => void sendSms()} loading={busy}>
          {t('reauthSendSms')}
        </Button>
      ) : (
        <input
          id={id}
          data-autofocus
          type={method === 'password' ? 'password' : 'text'}
          inputMode={method === 'password' ? undefined : 'numeric'}
          autoComplete={method === 'password' ? 'current-password' : 'one-time-code'}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className={inputClass}
        />
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {(method !== 'sms' || smsSent) && (
        <div className="flex justify-end">
          <Button type="submit" loading={busy} disabled={!value.trim()}>
            {t('continue')}
          </Button>
        </div>
      )}
    </form>
  );
}

function DeleteDialog({
  open,
  status,
  onClose,
}: {
  open: boolean;
  status: AccountDeletionStatus;
  onClose(): void;
}) {
  const t = useTranslations('account.privacy');
  const toMessage = useErrorMessage();
  const qc = useQueryClient();
  const [step, setStep] = useState<'confirm' | 'reauth'>('confirm');
  const [reason, setReason] = useState('');
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = { reason: useId(), agree: useId() };
  const del = useMutation({
    mutationFn: () => accountApi().requestDeletion(reason.trim() || undefined),
    onSuccess: () => {
      toast({ message: t('deleteRequested') });
      void qc.invalidateQueries({ queryKey: accountKeys.deletion });
      void qc.invalidateQueries({ queryKey: accountKeys.dataRequests });
      close();
    },
    onError: (e) => {
      if (isApiError(e) && e.code === 'STEP_UP_REQUIRED') setStep('reauth');
      else setError(toMessage(e));
    },
  });
  const close = () => {
    setStep('confirm');
    setReason('');
    setAgree(false);
    setError(null);
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={close}
      title={step === 'confirm' ? t('confirmTitle') : t('reauthTitle')}
      description={step === 'confirm' ? t('grace', { days: status.graceDays }) : undefined}
    >
      {step === 'confirm' ? (
        <form
          className="mt-5 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            if (status.reauthFresh) del.mutate();
            else setStep('reauth');
          }}
        >
          <div>
            <label htmlFor={ids.reason} className="mb-1.5 block text-sm font-medium text-fg-2">
              {t('reason')}
            </label>
            <textarea
              id={ids.reason}
              rows={3}
              maxLength={1000}
              value={reason}
              placeholder={t('reasonPlaceholder')}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-base outline-none placeholder:text-fg-3 focus:border-accent"
            />
          </div>
          <label htmlFor={ids.agree} className="flex items-start gap-3 text-sm">
            <input
              id={ids.agree}
              type="checkbox"
              checked={agree}
              onChange={(e) => setAgree(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-[var(--color-danger,#ef4444)]"
            />
            <span>{t('understand', { days: status.graceDays })}</span>
          </label>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={close}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              disabled={!agree}
              loading={del.isPending}
              className="bg-danger-strong text-white shadow-none hover:brightness-95"
            >
              {t('deleteSubmit')}
            </Button>
          </div>
        </form>
      ) : (
        <Reauth methods={status.reauthMethods} onDone={() => del.mutate()} />
      )}
    </Modal>
  );
}

/** Sozlamalar → Maxfiylik va maʼlumotlar: eksport (holat, yuklab olish) va hisobni o'chirish (imtiyoz muddati, bekor qilish). */
export function PrivacyView() {
  const t = useTranslations('account.privacy');
  const locale = useLocale();
  const toMessage = useErrorMessage();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const status = useAuth((s) => s.status);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const requests = useQuery({
    queryKey: accountKeys.dataRequests,
    queryFn: () => accountApi().dataRequests(),
    enabled: Boolean(user),
  });
  const deletion = useQuery({
    queryKey: accountKeys.deletion,
    queryFn: () => accountApi().deletionStatus(),
    enabled: Boolean(user),
  });
  const exportReq = useMutation({
    mutationFn: () => accountApi().requestExport(),
    onSuccess: () => {
      toast({ message: t('exportRequested') });
      void qc.invalidateQueries({ queryKey: accountKeys.dataRequests });
    },
    onError: (e) => toast({ message: toMessage(e), tone: 'error' }),
  });
  const cancel = useMutation({
    mutationFn: () => accountApi().cancelDeletion(),
    onSuccess: () => {
      toast({ message: t('deletionCancelled') });
      void qc.invalidateQueries({ queryKey: accountKeys.deletion });
      void qc.invalidateQueries({ queryKey: accountKeys.dataRequests });
    },
    onError: (e) => toast({ message: toMessage(e), tone: 'error' }),
  });

  if (status !== 'unknown' && !user)
    return (
      <SettingsPage title={t('title')} hint={t('subtitle')}>
        <GuestCard />
      </SettingsPage>
    );

  const pending = deletion.data?.pending;
  const exportBusy = requests.data?.some(
    (r) => r.type === 'export' && (r.status === 'pending' || r.status === 'processing'),
  );
  return (
    <SettingsPage title={t('title')} hint={t('subtitle')} testId="privacy-view">
      {pending && (
        <div
          role="status"
          className="flex flex-col gap-4 rounded-2xl border border-danger/40 bg-danger/10 p-5 sm:flex-row sm:items-center"
          data-testid="deletion-pending"
        >
          <AlertTriangle className="size-6 shrink-0 text-danger" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-bold">{t('pendingTitle')}</p>
            <p className="text-sm text-fg-2">
              {t('pendingHint', { date: formatDate(pending.scheduledFor, locale) })}
            </p>
          </div>
          <Button variant="secondary" loading={cancel.isPending} onClick={() => cancel.mutate()}>
            {t('cancelDeletion')}
          </Button>
        </div>
      )}

      <RecommendationsPrivacySection />

      <YoutubePrivacySection />

      <PrivacySection />

      <Section title={t('exportTitle')} hint={t('exportHint')}>
        {requests.isError ? (
          <ErrorState onRetry={() => void requests.refetch()} />
        ) : requests.isLoading ? (
          <div className="skeleton my-4 h-16 rounded-xl" />
        ) : requests.data?.length ? (
          <ul className="divide-y divide-white/[0.06]" aria-label={t('history')}>
            {requests.data.map((r) => (
              <RequestRow key={r.id} r={r} />
            ))}
          </ul>
        ) : null}
        <div className="py-4">
          <Button
            variant="outline"
            onClick={() => exportReq.mutate()}
            loading={exportReq.isPending}
            disabled={exportBusy}
          >
            {t('exportRequest')}
          </Button>
        </div>
      </Section>

      <Section title={t('legalTitle')}>
        {(
          [
            ['/privacy', 'privacyPolicy'],
            ['/terms', 'terms'],
          ] as const
        ).map(([href, key]) => (
          <Link
            key={href}
            href={href}
            className="flex min-h-14 items-center justify-between gap-3 font-medium hover:text-accent"
          >
            {t(key)}
            <ChevronRight className="size-5 shrink-0 text-fg-3" aria-hidden />
          </Link>
        ))}
      </Section>

      {!pending && deletion.data && (
        <Section title={t('deleteTitle')} hint={t('deleteHint')}>
          <div className="py-4 text-sm">
            <ul className="list-disc space-y-1 pl-5">
              {(['deleteItem1', 'deleteItem2', 'deleteItem3', 'deleteItem4'] as const).map((k) => (
                <li key={k}>{t(k)}</li>
              ))}
            </ul>
            <p className="mt-3">{t('grace', { days: deletion.data.graceDays })}</p>
            <p className="mt-2 text-fg-2">
              {t('deleteLegal')} {t('exportFirst')}
            </p>
            <Button
              variant="outline"
              onClick={() => setDeleteOpen(true)}
              className="mt-4 border-danger/50 text-danger hover:border-danger hover:bg-danger/10"
              data-testid="delete-account"
            >
              <Trash2 className="size-4" aria-hidden />
              {t('deleteStart')}
            </Button>
          </div>
          <DeleteDialog
            open={deleteOpen}
            status={deletion.data}
            onClose={() => setDeleteOpen(false)}
          />
        </Section>
      )}
    </SettingsPage>
  );
}
