'use client';

import { Shuffle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import { openPremiumUpsell, useFreeTier } from '@/stores/free-tier';

/**
 * Bepul tarif (`shuffleOnly`): albom/pleylist/"Yoqqanlar" sahifasidagi ishora — trek bosilganda to'plam aralash ijro
 * etiladi; "Premium" — upsell oynasi.
 */
export function ShuffleOnlyHint({ className }: { className?: string }) {
  const t = useTranslations('freeTier');
  const shuffleOnly = useFreeTier((s) => s.shuffleOnly);
  if (!shuffleOnly) return null;
  return (
    <div
      data-testid="shuffle-only-hint"
      className={cn(
        'flex items-center gap-3 rounded-xl border border-accent/30 bg-accent/10 px-3 py-2.5 text-sm',
        className,
      )}
    >
      <Shuffle className="size-4 shrink-0 text-accent" aria-hidden />
      <p className="flex-1 text-fg-2">{t('shuffleHint')}</p>
      <button
        type="button"
        onClick={() => openPremiumUpsell('shuffle')}
        className="shrink-0 rounded-full bg-accent px-3 py-1 text-xs font-bold text-on-accent hover:bg-accent-hover"
      >
        {t('shuffleHintCta')}
      </button>
    </div>
  );
}
