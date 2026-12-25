'use client';

import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { usePageChrome } from '@/components/layout/page-chrome';
import { Button, buttonClass } from '@/components/ui/button';
import { isApiError } from '@/lib/api/errors';
import { safeUrl } from '@/lib/utils/safe-url';
import { useAuth } from '@/stores/auth';
import { presaleApi, presaleKeys } from './presale-api';
import { usePlayPresale } from './presale-view';
import { SupporterBadge } from './supporter-badge';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POLL_MS = 2000;
const MAX_WAIT_MS = 90_000;

/** Provayderdan qaytish (`/presale/return?purchaseId=`): xarid holatini so'raydi; to'langach — darhol tinglash. */
export function PresaleReturnView() {
  const t = useTranslations('presale.return');
  usePageChrome(t('title'));
  const purchaseId = useSearchParams().get('purchaseId') ?? '';
  const valid = UUID_RE.test(purchaseId);
  const authStatus = useAuth((s) => s.status);
  const [started] = useState(() => Date.now());
  const [timedOut, setTimedOut] = useState(false);
  const play = usePlayPresale();
  const q = useQuery({
    queryKey: presaleKeys.purchase(purchaseId),
    queryFn: () => presaleApi().purchase(purchaseId),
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

  const d = q.data;
  let view: {
    icon: typeof CheckCircle2;
    tone: string;
    title: string;
    text?: string;
    spin?: boolean;
  };
  if (!valid || (isApiError(q.error) && q.error.statusCode === 404))
    view = { icon: XCircle, tone: 'text-danger', title: t('missing') };
  else if (q.isError)
    view = { icon: XCircle, tone: 'text-danger', title: t('failed'), text: t('failedText') };
  else if (d?.status === 'paid')
    view = {
      icon: CheckCircle2,
      tone: 'text-success',
      title: t('success', { number: d.supporterNumber ?? 0 }),
      text: t('successText'),
    };
  else if (d && (d.status === 'failed' || d.status === 'canceled'))
    view = { icon: XCircle, tone: 'text-danger', title: t('failed'), text: t('failedText') };
  else if (timedOut && d)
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
  const receipt = safeUrl(d?.fiscalReceiptUrl);

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center px-4 pb-16 pt-10 text-center md:pt-16">
      <div role="status" aria-live="polite" className="flex flex-col items-center">
        <span className="mb-6 inline-flex size-20 items-center justify-center rounded-full bg-white/[0.04] ring-1 ring-white/10">
          <Icon className={`size-10 ${view.tone} ${view.spin ? 'animate-spin' : ''}`} aria-hidden />
        </span>
        <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">{view.title}</h1>
        {view.text && <p className="mt-3 text-fg-2">{view.text}</p>}
        {d?.status === 'paid' && d.supporterNumber && (
          <SupporterBadge number={d.supporterNumber} className="mt-4" />
        )}
      </div>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {d?.status === 'paid' && (
          <Button size="lg" loading={play.isPending} onClick={() => play.mutate(d.presaleId)}>
            {t('listen')}
          </Button>
        )}
        {receipt && (
          <a
            href={receipt}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass({ variant: 'outline' })}
          >
            {t('receipt')}
          </a>
        )}
        {d && (
          <Link href={`/presale/${d.presaleId}`} className={buttonClass({ variant: 'ghost' })}>
            {t('back')}
          </Link>
        )}
      </div>
    </div>
  );
}
