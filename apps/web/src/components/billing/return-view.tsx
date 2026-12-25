'use client';

import { cardBindIdSchema } from '@zornavo/shared';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { usePageChrome } from '@/components/layout/page-chrome';
import { buttonClass } from '@/components/ui/button';
import { isApiError } from '@/lib/api/errors';
import { useAuth } from '@/stores/auth';
import { billingApi, isSafeRedirect } from './billing-api';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POLL_MS = 2000;
const MAX_WAIT_MS = 90_000;

/** Provayderdan qaytgandan keyin: to'lov holatini (yoki `?bind=` — karta biriktirish holatini) API'dan so'raydi. */
export function ReturnView() {
  const params = useSearchParams();
  const bind = params.get('bind');
  if (bind !== null) return <CardBindReturn bindId={bind} />;
  return <PaymentReturn />;
}

/** Octo hosted sahifasidan qaytish: karta tokeni callback orqali saqlanguncha holatni so'raydi. */
function CardBindReturn({ bindId }: { bindId: string }) {
  const t = useTranslations('billing.return');
  const tc = useTranslations('billing.common');
  usePageChrome(t('title'));
  const valid = cardBindIdSchema.safeParse(bindId).success;
  const authStatus = useAuth((s) => s.status);
  const [started] = useState(() => Date.now());
  const [timedOut, setTimedOut] = useState(false);
  const q = useQuery({
    queryKey: ['billing', 'card-bind', bindId],
    queryFn: () => billingApi().cardBindStatus(bindId),
    enabled: valid && authStatus === 'authenticated',
    retry: (n, e) => !(isApiError(e) && e.statusCode === 404) && n < 2,
    refetchInterval: (query) => {
      if (query.state.data && query.state.data.status !== 'pending') return false;
      return Date.now() - started > MAX_WAIT_MS ? false : POLL_MS;
    },
  });
  useEffect(() => {
    const id = setTimeout(() => setTimedOut(true), MAX_WAIT_MS);
    return () => clearTimeout(id);
  }, []);
  const status = q.data?.status;
  let view: {
    icon: typeof CheckCircle2;
    tone: string;
    title: string;
    text?: string;
    spin?: boolean;
  };
  if (!valid || (isApiError(q.error) && q.error.statusCode === 404))
    view = { icon: XCircle, tone: 'text-danger', title: t('cardMissing') };
  else if (authStatus === 'anonymous')
    view = { icon: Clock, tone: 'text-fg-2', title: tc('loginRequired') };
  else if (q.isError) view = { icon: XCircle, tone: 'text-danger', title: tc('error') };
  else if (status === 'succeeded')
    view = {
      icon: CheckCircle2,
      tone: 'text-success',
      title: t('cardSucceeded'),
      text: t('cardSucceededText'),
    };
  else if (status === 'failed')
    view = {
      icon: XCircle,
      tone: 'text-danger',
      title: t('cardFailed'),
      text: t('cardFailedText'),
    };
  else if (timedOut && status)
    view = {
      icon: Clock,
      tone: 'text-accent',
      title: t('cardPending'),
      text: t('cardPendingText'),
    };
  else
    view = {
      icon: Loader2,
      tone: 'text-accent',
      title: t('cardChecking'),
      text: t('checkingHint'),
      spin: true,
    };
  const Icon = view.icon;
  const card = q.data?.method;
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center px-4 pb-16 pt-10 text-center md:pt-16">
      <div role="status" aria-live="polite" className="flex flex-col items-center">
        <span className="mb-6 inline-flex size-20 items-center justify-center rounded-full bg-white/[0.04] ring-1 ring-white/10">
          <Icon className={`size-10 ${view.tone} ${view.spin ? 'animate-spin' : ''}`} aria-hidden />
        </span>
        <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">{view.title}</h1>
        {card && (
          <p className="mt-2 font-medium">
            <span className="uppercase">{card.brand ?? ''}</span> •••• {card.last4 ?? '••••'}
          </p>
        )}
        {view.text && <p className="mt-3 text-fg-2">{view.text}</p>}
      </div>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/account/subscription" className={buttonClass({})}>
          {t('toAccount')}
        </Link>
      </div>
    </div>
  );
}

function PaymentReturn() {
  const t = useTranslations('billing.return');
  const tc = useTranslations('billing.common');
  usePageChrome(t('title'));
  const params = useSearchParams();
  const paymentId = params.get('paymentId') ?? '';
  const valid = UUID_RE.test(paymentId);
  const authStatus = useAuth((s) => s.status);
  const [started] = useState(() => Date.now());
  const [timedOut, setTimedOut] = useState(false);

  const q = useQuery({
    queryKey: ['billing', 'payment', paymentId],
    queryFn: () => billingApi().payment(paymentId),
    enabled: valid && authStatus === 'authenticated',
    retry: (n, e) => !(isApiError(e) && e.statusCode === 404) && n < 2,
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      if (s && s !== 'pending' && s !== 'processing') return false;
      return Date.now() - started > MAX_WAIT_MS ? false : POLL_MS;
    },
  });

  useEffect(() => {
    const id = setTimeout(() => setTimedOut(true), MAX_WAIT_MS);
    return () => clearTimeout(id);
  }, []);

  const status = q.data?.status;
  let view: {
    icon: typeof CheckCircle2;
    tone: string;
    title: string;
    text?: string;
    spin?: boolean;
  };
  if (!valid || (isApiError(q.error) && q.error.statusCode === 404))
    view = { icon: XCircle, tone: 'text-danger', title: t('missing') };
  else if (authStatus === 'anonymous')
    view = { icon: Clock, tone: 'text-fg-2', title: tc('loginRequired') };
  else if (q.isError) view = { icon: XCircle, tone: 'text-danger', title: tc('error') };
  else if (status === 'succeeded')
    view = {
      icon: CheckCircle2,
      tone: 'text-success',
      title: t('succeeded'),
      text: t('succeededText'),
    };
  else if (status === 'failed' || status === 'canceled')
    view = { icon: XCircle, tone: 'text-danger', title: t('failed'), text: t('failedText') };
  else if (status === 'refunded' || status === 'partially_refunded')
    view = { icon: CheckCircle2, tone: 'text-fg-2', title: t('refunded') };
  else if (timedOut && status)
    view = { icon: Clock, tone: 'text-accent', title: t('pending'), text: t('pendingText') };
  else
    view = {
      icon: Loader2,
      tone: 'text-accent',
      title: t('checking'),
      text: t('checkingHint'),
      spin: true,
    };

  const Icon = view.icon;
  const resume =
    q.data?.redirectUrl &&
    (status === 'pending' || status === 'processing') &&
    isSafeRedirect(q.data.redirectUrl)
      ? q.data.redirectUrl
      : null;

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center px-4 pb-16 pt-10 text-center md:pt-16">
      <div role="status" aria-live="polite" className="flex flex-col items-center">
        <span className="mb-6 inline-flex size-20 items-center justify-center rounded-full bg-white/[0.04] ring-1 ring-white/10">
          <Icon className={`size-10 ${view.tone} ${view.spin ? 'animate-spin' : ''}`} aria-hidden />
        </span>
        <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">{view.title}</h1>
        {view.text && <p className="mt-3 text-fg-2">{view.text}</p>}
      </div>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {status === 'succeeded' && (
          <Link href="/account/subscription" className={buttonClass({})}>
            {t('toAccount')}
          </Link>
        )}
        {resume && timedOut && (
          <a href={resume} className={buttonClass({})}>
            {t('continuePayment')}
          </a>
        )}
        {(status === 'failed' || status === 'canceled') && (
          <Link href="/premium" className={buttonClass({})}>
            {t('tryAgain')}
          </Link>
        )}
        <Link href="/" className={buttonClass({ variant: 'outline' })}>
          {t('toHome')}
        </Link>
      </div>
    </div>
  );
}
