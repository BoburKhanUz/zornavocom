'use client';

import {
  formatCountdown,
  PREMIUM_UPSELL_BENEFITS,
  type PremiumUpsellBenefit,
} from '@zornavo/shared';
import { Check, Crown, Timer } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { buttonClass } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { usePublicSettings } from '@/lib/listener-config';
import { useFreeTier } from '@/stores/free-tier';

/** Teskari sanoq (soniya) — `retryAt` gacha, har soniyada yangilanadi. */
export function useCountdown(retryAt: number | null | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!retryAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [retryAt]);
  return retryAt ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : 0;
}

/**
 * Yagona Premium upsell oynasi (PremiumGate): bepul tarif cheklovlari (aralash ijro, bittasini takrorlash, skip limiti,
 * sifat, offline, oqim, erta kirish) shu oynani `openPremiumUpsell(reason)` bilan ochadi. Afzalliklar ro'yxati umumiy.
 */
export function PremiumUpsellSheet() {
  const t = useTranslations('freeTier');
  const upsell = useFreeTier((s) => s.upsell);
  const close = useFreeTier((s) => s.closeUpsell);
  const settings = usePublicSettings();
  const left = useCountdown(upsell?.reason === 'skip' ? upsell.retryAt : null);
  const reason = upsell?.reason ?? 'generic';
  const limit = upsell?.limit ?? settings.free_skip_limit_per_hour;

  return (
    <Modal
      open={!!upsell}
      onClose={close}
      title={t(`upsell.reasons.${reason}.title`)}
      description={t(`upsell.reasons.${reason}.text`, { count: limit })}
    >
      <div data-testid="premium-upsell" className="mt-5">
        {reason === 'skip' && (
          <p
            role="timer"
            aria-live="polite"
            className="mb-4 flex items-center gap-2 rounded-xl bg-accent/10 px-3 py-2 text-sm font-semibold text-accent"
          >
            <Timer className="size-4" aria-hidden />
            {left > 0
              ? t('upsell.skipCountdown', { time: formatCountdown(left) })
              : t('upsell.skipReady')}
          </p>
        )}
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg-2">
          <Crown className="size-4 text-accent" aria-hidden />
          {t('upsell.benefitsTitle')}
        </p>
        <ul className="space-y-2">
          {PREMIUM_UPSELL_BENEFITS.map((b: PremiumUpsellBenefit) => (
            <li key={b} className="flex items-center gap-2.5 text-[15px]">
              <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
                <Check className="size-3.5" strokeWidth={3} aria-hidden />
              </span>
              {t(`upsell.benefits.${b}`)}
            </li>
          ))}
        </ul>
        <div className="mt-6 flex flex-col gap-2">
          <Link
            href="/premium"
            onClick={close}
            className={buttonClass({ size: 'lg', className: 'w-full' })}
            data-autofocus
          >
            {t('upsell.cta')}
          </Link>
          <button
            type="button"
            onClick={close}
            className={buttonClass({ variant: 'ghost', className: 'w-full' })}
          >
            {t('upsell.later')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
