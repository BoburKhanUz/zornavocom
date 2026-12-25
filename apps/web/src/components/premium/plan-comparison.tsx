'use client';

import { buildPlanComparison, FREE_FOR_ALL_FEATURES, type PlanCell } from '@zornavo/shared';
import { Check, Minus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePublicSettings } from '@/lib/listener-config';
import { cn } from '@/lib/utils/cn';

/**
 * `/premium` — Bepul va Premium taqqoslash jadvali. Qatorlar va qiymatlar sozlamalardan (`buildPlanComparison`):
 * skip limiti raqami, shuffle cheklovi, sifat (kbit/s), offline, oqim, reklama — admin panelda o'zgarsa shu yerda ham.
 */
export function PlanComparison({ className }: { className?: string }) {
  const t = useTranslations('freeTier.compare');
  const settings = usePublicSettings();
  const rows = buildPlanComparison(settings);

  const cell = (c: PlanCell, premium: boolean) => {
    if (c.kind === 'yes')
      return (
        <Check
          className={cn('mx-auto size-5', premium ? 'text-accent' : 'text-fg-2')}
          strokeWidth={3}
          aria-label={t('cell.yes')}
        />
      );
    if (c.kind === 'no')
      return <Minus className="mx-auto size-5 text-fg-3" aria-label={t('cell.no')} />;
    const params: Record<string, number> =
      c.kind === 'perHour' ? { count: c.count } : c.kind === 'kbps' ? { kbps: c.kbps } : {};
    return (
      <span className={cn('text-sm font-semibold', premium ? 'text-accent' : 'text-fg-2')}>
        {t(`cell.${c.kind}`, params)}
      </span>
    );
  };

  return (
    <section
      aria-labelledby="plan-compare"
      data-testid="plan-comparison"
      className={cn('rounded-2xl border border-white/[0.06] bg-surface p-5 md:p-6', className)}
    >
      <h2 id="plan-compare" className="mb-1 text-lg font-bold">
        {t('title')}
      </h2>
      {settings.all_free_mode && <p className="mb-3 text-sm text-fg-3">{t('allFreeNote')}</p>}
      <table className="mt-3 w-full table-fixed border-collapse text-left">
        <thead>
          <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-fg-3">
            <th scope="col" className="w-1/2 py-2 font-semibold">
              {t('feature')}
            </th>
            <th scope="col" className="py-2 text-center font-semibold">
              {t('free')}
            </th>
            <th scope="col" className="py-2 text-center font-semibold text-accent">
              {t('premium')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.row} className="border-b border-white/[0.05] last:border-0">
              <th scope="row" className="py-3 pr-2 text-[15px] font-medium">
                {t(`rows.${r.row}`)}
              </th>
              <td className="py-3 text-center">{cell(r.free, false)}</td>
              <td className="py-3 text-center">{cell(r.premium, true)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-5 rounded-xl bg-white/[0.03] p-4">
        <p className="text-sm font-semibold">{t('freeForAllTitle')}</p>
        <p className="mt-1 text-sm text-fg-2">
          {FREE_FOR_ALL_FEATURES.map((f) => t(`freeForAll.${f}`)).join(' · ')}
        </p>
      </div>
    </section>
  );
}
