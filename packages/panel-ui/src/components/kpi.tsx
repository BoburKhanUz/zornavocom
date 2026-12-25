'use client';
import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { cn } from '../lib/cn';
import { delta, formatCompact, formatPercent } from '../lib/format';
import { useI18n } from '../i18n/provider';
import { Skeleton } from './card';
import { useMediaQuery } from '../hooks/use-media-query';

export function KpiCard({
  label,
  value,
  previous,
  icon,
  spark,
  format,
  loading,
  hint,
}: {
  label: ReactNode;
  value: number;
  previous?: number;
  icon?: ReactNode;
  spark?: number[];
  format?: (v: number) => string;
  loading?: boolean;
  hint?: ReactNode;
}) {
  // Mobilda sparkline ko'rsatilmaydi: yashirin konteynerda Recharts o'lchamni 0 deb ogohlantiradi
  const showSpark = useMediaQuery('(min-width: 640px)');
  const { locale, t } = useI18n();
  if (loading) {
    return (
      <div className="rounded-xl border border-line bg-bg-raised p-4 sm:p-5">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="mt-3 h-8 w-32" />
        <Skeleton className="mt-3 h-3 w-40" />
      </div>
    );
  }
  const d = previous !== undefined ? delta(value, previous) : null;
  const up = d !== null && d >= 0;
  return (
    <div className="relative overflow-hidden rounded-xl border border-line bg-bg-raised p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <p
          className="line-clamp-2 min-w-0 text-sm font-medium leading-snug text-fg-muted"
          title={typeof label === 'string' ? label : undefined}
        >
          {label}
        </p>
        {icon && <span className="text-fg-subtle [&_svg]:size-4">{icon}</span>}
      </div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <KpiValue text={format ? format(value) : formatCompact(value, locale)} />
        {spark && spark.length > 1 && showSpark && (
          <div className="h-9 w-16 min-w-0 shrink 2xl:w-24" aria-hidden>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={spark.map((v, i) => ({ i, v }))}
                margin={{ top: 2, right: 0, bottom: 0, left: 0 }}
              >
                <defs>
                  <linearGradient id="kpi-spark" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#facc15" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#facc15" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <Area
                  type="monotone"
                  dataKey="v"
                  stroke="#facc15"
                  strokeWidth={1.5}
                  fill="url(#kpi-spark)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
      <div className="mt-2.5 flex items-center gap-1.5 text-xs">
        {d !== null ? (
          <>
            <span
              className={cn(
                'inline-flex items-center gap-0.5 font-semibold',
                up ? 'text-emerald-400' : 'text-red-400',
              )}
            >
              {up ? (
                <ArrowUpRight className="size-3.5" aria-hidden />
              ) : (
                <ArrowDownRight className="size-3.5" aria-hidden />
              )}
              {formatPercent(Math.abs(d), locale)}
            </span>
            <span className="truncate text-fg-subtle">{t('common.vsPrevious')}</span>
          </>
        ) : (
          <span className="text-fg-subtle">{hint ?? '\u00a0'}</span>
        )}
      </div>
    </div>
  );
}

/**
 * Qiymat + birlik ("1 131 000 so'm"): birlik kichikroq va alohida qatorga o'tishi mumkin — tor kartalarda
 * (390px, 2 ustun) raqam kesilmaydi. Raqamning o'zi bo'linmaydi.
 */
function KpiValue({ text }: { text: string }) {
  const m = /^(.*\d[%]?)\u00a0(\D+)$/.exec(text);
  return (
    <p className="tabular min-w-0 text-[26px] font-bold leading-none tracking-tight text-fg sm:text-[28px]">
      <span className="whitespace-nowrap">{m ? m[1] : text}</span>
      {m && (
        <span className="whitespace-nowrap text-base font-semibold text-fg-muted"> {m[2]}</span>
      )}
    </p>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  size = 'md',
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  label: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex max-w-full overflow-x-auto rounded-lg border border-line bg-bg-raised p-0.5 [scrollbar-width:none]"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'shrink-0 whitespace-nowrap rounded-md px-3 font-medium transition-colors [@media(pointer:coarse)]:min-h-[40px]',
            size === 'sm' ? 'h-7 text-xs' : 'h-8 text-sm',
            value === o.value ? 'bg-white/10 text-fg' : 'text-fg-muted hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
