'use client';
import { useState, type ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from 'recharts';

interface YTickProps {
  x?: number | string;
  y?: number | string;
  payload?: { value: number };
}
/** Y o'qi belgisi bir qatorda ("800 ming" ikki qatorga bo'linmasligi uchun). */
function YTick({ x, y, payload, fmt }: YTickProps & { fmt: (v: number) => string }) {
  return (
    <text x={Number(x)} y={Number(y)} dy={4} textAnchor="end" fill={AXIS} fontSize={12}>
      {payload ? fmt(payload.value) : ''}
    </text>
  );
}
import { BarChart3, Table2 } from 'lucide-react';
import { useI18n } from '../i18n/provider';
import { formatCompact, formatDate, formatNumber } from '../lib/format';
import { Button } from './button';
import { cn } from '../lib/cn';

/** Bitta seriya — brend oltin rangi. Ko'p seriya — qorong'i fon uchun tekshirilgan (CVD) kategorik palitra, qat'iy tartibda. */
export const SERIES_SINGLE = '#facc15';
export const SERIES_COLORS = [
  '#338ced',
  '#e76624',
  '#00a888',
  '#d28e05',
  '#e24d8b',
  '#0aac23',
  '#9887ef',
  '#eb6263',
] as const;
const GRID = 'rgba(255,255,255,0.06)';
const AXIS = '#8b98ab';

export interface SeriesDef {
  key: string;
  label: string;
  color?: string;
}

function ChartTooltip({
  active,
  payload,
  label,
  formatLabel,
  formatValue,
}: {
  active?: boolean;
  payload?: { name: string; value: number; color: string; dataKey: string }[];
  label?: string;
  formatLabel: (l: string) => string;
  formatValue: (v: number) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line-strong bg-bg-overlay px-3 py-2 text-xs shadow-pop">
      <p className="mb-1 font-medium text-fg">{formatLabel(String(label))}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center gap-2 text-fg-muted">
          <span className="size-2 rounded-full" style={{ background: p.color }} aria-hidden />
          <span>{p.name}</span>
          <span className="tabular ml-auto pl-3 font-semibold text-fg">{formatValue(p.value)}</span>
        </p>
      ))}
    </div>
  );
}

export function TimeSeriesChart<T extends Record<string, string | number>>({
  data,
  xKey,
  series,
  height = 280,
  valueFormat,
  dateFormat,
  title,
}: {
  data: T[];
  xKey: keyof T & string;
  series: SeriesDef[];
  height?: number;
  valueFormat?: (v: number) => string;
  dateFormat?: Intl.DateTimeFormatOptions;
  title: string;
}) {
  const { locale, t } = useI18n();
  const [table, setTable] = useState(false);
  const fmtV = valueFormat ?? ((v: number) => formatNumber(v, locale));
  const fmtX = (v: string) =>
    formatDate(v, locale, dateFormat ?? { day: 'numeric', month: 'short' });
  const single = series.length === 1;
  const colors = series.map(
    (s, i) => s.color ?? (single ? SERIES_SINGLE : SERIES_COLORS[i % SERIES_COLORS.length]),
  );
  return (
    <div className="relative">
      <div
        className={cn(
          'flex items-center justify-between gap-2',
          single ? 'absolute right-0 top-0 z-[1]' : 'mb-2',
        )}
      >
        {!single ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
            {series.map((s, i) => (
              <li key={s.key} className="flex items-center gap-1.5">
                <span
                  className="h-0.5 w-3 rounded-full"
                  style={{ background: colors[i] }}
                  aria-hidden
                />
                {s.label}
              </li>
            ))}
          </ul>
        ) : null}
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setTable((v) => !v)}
          aria-pressed={table}
          aria-label={table ? t('common.showChart') : t('common.showTable')}
        >
          {table ? <BarChart3 /> : <Table2 />}
        </Button>
      </div>
      {table ? (
        <div
          className={cn(
            'max-h-[320px] overflow-auto rounded-lg border border-line',
            single && 'mr-11',
          )}
        >
          <table className="w-full text-sm" aria-label={title}>
            <thead className="sticky top-0 bg-bg-raised">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-semibold text-fg-subtle">
                  {t('common.day')}
                </th>
                {series.map((s) => (
                  <th
                    key={s.key}
                    className="px-3 py-2 text-right text-xs font-semibold text-fg-subtle"
                  >
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((row, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="px-3 py-1.5 text-fg-muted">{fmtX(String(row[xKey]))}</td>
                  {series.map((s) => (
                    <td key={s.key} className="tabular px-3 py-1.5 text-right text-fg">
                      {fmtV(Number(row[s.key]))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ height }} role="img" aria-label={title}>
          <ResponsiveContainer width="100%" height="100%">
            {single ? (
              <AreaChart data={data} margin={{ top: 8, right: 44, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id={`fill-${series[0].key}`} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor={colors[0]} stopOpacity={0.28} />
                    <stop offset="100%" stopColor={colors[0]} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis
                  dataKey={xKey}
                  tickFormatter={fmtX}
                  stroke={AXIS}
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis
                  tick={(p: YTickProps) => <YTick {...p} fmt={(v) => formatCompact(v, locale)} />}
                  stroke={AXIS}
                  tickLine={false}
                  axisLine={false}
                  width={64}
                />
                <RTooltip
                  cursor={{ stroke: 'rgba(255,255,255,0.25)' }}
                  content={<ChartTooltip formatLabel={fmtX} formatValue={fmtV} />}
                />
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey={series[0].key}
                  name={series[0].label}
                  stroke={colors[0]}
                  strokeWidth={2}
                  fill={`url(#fill-${series[0].key})`}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: '#121214' }}
                />
              </AreaChart>
            ) : (
              <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis
                  dataKey={xKey}
                  tickFormatter={fmtX}
                  stroke={AXIS}
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis
                  tick={(p: YTickProps) => <YTick {...p} fmt={(v) => formatCompact(v, locale)} />}
                  stroke={AXIS}
                  tickLine={false}
                  axisLine={false}
                  width={64}
                />
                <RTooltip
                  cursor={{ stroke: 'rgba(255,255,255,0.25)' }}
                  content={<ChartTooltip formatLabel={fmtX} formatValue={fmtV} />}
                />
                {series.map((s, i) => (
                  <Line
                    isAnimationActive={false}
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={colors[i]}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: '#121214' }}
                  />
                ))}
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

/** Gorizontal ro'yxat-bar: manbalar, shaharlar, qidiruvlar uchun (HTML, to'liq o'qiladigan). */
export function BarList({
  items,
  valueFormat,
  max,
}: {
  items: { label: ReactNode; value: number; hint?: ReactNode }[];
  valueFormat?: (v: number) => string;
  max?: number;
}) {
  const { locale } = useI18n();
  const top = max ?? Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((it, i) => (
        <li key={i}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-fg">{it.label}</span>
            <span className="tabular shrink-0 text-fg-muted">
              {valueFormat ? valueFormat(it.value) : formatNumber(it.value, locale)}
              {it.hint && <span className="ml-1.5 text-xs text-fg-subtle">{it.hint}</span>}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-white/[0.06]">
            <div
              className="h-full rounded-full bg-accent/80"
              style={{ width: `${Math.max(2, (it.value / top) * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function DonutChart({
  items,
  title,
  valueFormat,
}: {
  items: { label: string; value: number }[];
  title: string;
  valueFormat?: (v: number) => string;
}) {
  const { locale } = useI18n();
  const total = items.reduce((s, i) => s + i.value, 0) || 1;
  return (
    <div className="flex items-center gap-6">
      <div className="size-32 shrink-0" role="img" aria-label={title}>
        {/* Recharts sektorlari role="img" bilan chiqadi (axe svg-img-alt) — ma'lumot yonidagi ro'yxatda, grafik AT'dan yashirin. */}
        <div className="size-full" aria-hidden>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={items}
                dataKey="value"
                nameKey="label"
                rootTabIndex={-1}
                innerRadius="62%"
                outerRadius="100%"
                paddingAngle={2}
                stroke="#121214"
                strokeWidth={2}
                isAnimationActive={false}
              >
                {items.map((_, i) => (
                  <Cell key={i} fill={SERIES_COLORS[i % SERIES_COLORS.length]} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>
      <ul className="flex min-w-0 flex-1 flex-col gap-2 text-sm">
        {items.map((it, i) => (
          <li key={it.label} className="flex items-center gap-2">
            <span
              className="size-2.5 shrink-0 rounded-sm"
              style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }}
              aria-hidden
            />
            <span className="truncate text-fg-muted">{it.label}</span>
            <span className="tabular ml-auto font-medium text-fg">
              {valueFormat
                ? valueFormat(it.value)
                : `${formatNumber((it.value / total) * 100, locale, { maximumFractionDigits: 0 })}%`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SimpleBarChart<T extends Record<string, string | number>>({
  data,
  xKey,
  yKey,
  label,
  height = 240,
  valueFormat,
  highlightIndex,
}: {
  data: T[];
  xKey: keyof T & string;
  yKey: keyof T & string;
  label: string;
  height?: number;
  valueFormat?: (v: number) => string;
  highlightIndex?: number;
}) {
  const { locale } = useI18n();
  const fmtV = valueFormat ?? ((v: number) => formatNumber(v, locale));
  return (
    <div style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis
            dataKey={xKey}
            stroke={AXIS}
            fontSize={12}
            tickLine={false}
            axisLine={false}
            interval={data.length > 12 ? 'preserveStartEnd' : 0}
            minTickGap={8}
          />
          <YAxis
            tick={(p: YTickProps) => <YTick {...p} fmt={(v) => formatCompact(v, locale)} />}
            stroke={AXIS}
            tickLine={false}
            axisLine={false}
            width={64}
          />
          <RTooltip
            cursor={{ fill: 'rgba(255,255,255,0.04)' }}
            content={<ChartTooltip formatLabel={(l) => l} formatValue={fmtV} />}
          />
          <Bar dataKey={yKey} name={label} radius={[4, 4, 0, 0]} maxBarSize={48}>
            {data.map((_, i) => (
              <Cell
                key={i}
                fill={
                  highlightIndex === undefined || highlightIndex === i
                    ? SERIES_SINGLE
                    : 'rgba(250,204,21,0.35)'
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ChartSkeleton({
  height = 280,
  className,
}: {
  height?: number;
  className?: string;
}) {
  return (
    <div className={cn('flex items-end gap-2', className)} style={{ height }} aria-hidden>
      {Array.from({ length: 18 }).map((_, i) => (
        <div
          key={i}
          className="skeleton flex-1 rounded-t"
          style={{ height: `${30 + ((i * 37) % 60)}%` }}
        />
      ))}
    </div>
  );
}
