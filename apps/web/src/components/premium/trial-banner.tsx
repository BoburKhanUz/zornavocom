'use client';

import { trialDaysLeft } from '@zornavo/shared';
import { Crown } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { buttonClass } from '@/components/ui/button';
import { useFreeTier } from '@/stores/free-tier';

/** "Premium sinov: X kun qoldi" — faol xush kelibsiz sinovda (profil/sozlamalar/obuna sahifasi). */
export function TrialBanner({ className }: { className?: string }) {
  const t = useTranslations('freeTier.trial');
  const endsAt = useFreeTier((s) => s.trialEndsAt);
  const days = trialDaysLeft(endsAt);
  if (days <= 0) return null;
  return (
    <div
      role="status"
      data-testid="trial-banner"
      className={`flex flex-col gap-3 rounded-2xl border border-accent/40 bg-gradient-to-r from-accent/15 to-transparent p-4 sm:flex-row sm:items-center sm:justify-between ${className ?? ''}`}
    >
      <div className="flex items-start gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent">
          <Crown className="size-5" aria-hidden />
        </span>
        <div>
          <p className="font-bold text-accent">{t('banner', { days })}</p>
          <p className="mt-0.5 text-sm text-fg-2">{t('bannerText')}</p>
        </div>
      </div>
      <Link href="/premium" className={buttonClass({ size: 'sm', className: 'shrink-0' })}>
        {t('subscribe')}
      </Link>
    </div>
  );
}
