'use client';
/**
 * Sana va sana+vaqt maydonlari (brauzerning `type="date"`/`datetime-local` o'rniga): doim `dd.MM.yyyy` va 24 soatlik
 * `HH:mm`, platforma vaqti (Asia/Tashkent) bo'yicha — brauzer mintaqasi va lokali (12h, mm/dd/yyyy) ta'sir qilmaydi.
 * Klaviaturadan yozish (niqob) va kalendar oynasi.
 */
import { useEffect, useMemo, useState, type FocusEvent } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatDate as sharedFormatDate, formatMonth } from '@zornavo/shared';
import { cn } from '../lib/cn';
import { Input } from './input';
import { Popover, PopoverContent, PopoverTrigger } from './menu';
import { useI18n } from '../i18n/provider';
import {
  PLATFORM_TIMEZONE,
  displayToIsoDate,
  isoDateToDisplay,
  maskDateTyping,
  maskTimeTyping,
  monthGrid,
  normalizeTime,
  todayIn,
  zonedParts,
  zonedToIso,
} from '../lib/datetime';

interface A11yProps {
  id?: string;
  name?: string;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean | 'true' | 'false';
}

export interface DateInputProps extends A11yProps {
  /** "YYYY-MM-DD" yoki "". */
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  min?: string;
  max?: string;
}

function Calendar({
  value,
  min,
  max,
  onPick,
  timeZone,
}: {
  value: string;
  min?: string;
  max?: string;
  onPick: (iso: string) => void;
  timeZone: string;
}) {
  const { t, locale } = useI18n();
  const today = todayIn(timeZone);
  const start = value || today;
  const [ym, setYm] = useState(() => ({
    y: Number(start.slice(0, 4)),
    m: Number(start.slice(5, 7)),
  }));
  const weeks = useMemo(() => monthGrid(ym.y, ym.m), [ym]);
  const shift = (d: number) =>
    setYm(({ y, m }) =>
      m + d < 1 ? { y: y - 1, m: 12 } : m + d > 12 ? { y: y + 1, m: 1 } : { y, m: m + d },
    );
  const days = t('common.weekdaysShort').split(',');
  return (
    <div className="flex flex-col gap-2" role="group" aria-label={t('common.calendar')}>
      <div className="flex items-center justify-between">
        <button
          type="button"
          className="flex size-8 items-center justify-center rounded-md text-fg-muted hover:bg-white/5 hover:text-fg"
          onClick={() => shift(-1)}
          aria-label={t('common.prevMonth')}
        >
          <ChevronLeft className="size-4" />
        </button>
        <span className="text-sm font-semibold capitalize text-fg" aria-live="polite">
          {formatMonth(`${ym.y}-${String(ym.m).padStart(2, '0')}-01`, locale)}
        </span>
        <button
          type="button"
          className="flex size-8 items-center justify-center rounded-md text-fg-muted hover:bg-white/5 hover:text-fg"
          onClick={() => shift(1)}
          aria-label={t('common.nextMonth')}
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
      <table className="w-full table-fixed border-collapse text-center text-sm">
        <thead>
          <tr>
            {days.map((d) => (
              <th key={d} scope="col" className="pb-1 text-xs font-medium text-fg-subtle">
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((w, i) => (
            <tr key={i}>
              {w.map((d, j) => {
                if (!d) return <td key={j} />;
                const off = (min && d < min) || (max && d > max);
                const sel = d === value;
                return (
                  <td key={j} className="p-0.5">
                    <button
                      type="button"
                      disabled={!!off}
                      onClick={() => onPick(d)}
                      aria-pressed={sel}
                      aria-label={sharedFormatDate(d, locale, { month: 'long' })}
                      className={cn(
                        'h-8 w-full rounded-md tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-30',
                        sel
                          ? 'bg-accent font-semibold text-accent-fg'
                          : 'text-fg hover:bg-white/10',
                        !sel && d === today && 'ring-1 ring-inset ring-accent/60',
                      )}
                    >
                      {Number(d.slice(8))}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Sana: `dd.MM.yyyy`, qiymat — "YYYY-MM-DD". */
export function DateInput({
  value,
  onChange,
  onBlur,
  min,
  max,
  id,
  name,
  disabled,
  className,
  ...aria
}: DateInputProps) {
  const { t } = useI18n();
  const [text, setText] = useState(() => isoDateToDisplay(value));
  const [bad, setBad] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // Tashqaridan kelgan qiymat (forma reset) — matnni yangilaymiz, foydalanuvchi yozayotgan to'liqsiz matnni emas.
    if (displayToIsoDate(text) !== value) {
      setText(isoDateToDisplay(value));
      setBad(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const commit = (s: string) => {
    const iso = displayToIsoDate(s);
    if (iso === null) {
      setBad(true);
      return;
    }
    setBad(false);
    if (iso !== value) onChange(iso);
  };
  return (
    <div className={cn('flex items-stretch gap-1.5', className)}>
      <Input
        id={id}
        name={name}
        disabled={disabled}
        inputMode="numeric"
        autoComplete="off"
        placeholder={t('common.datePlaceholder')}
        value={text}
        maxLength={10}
        className="tabular-nums"
        {...aria}
        aria-invalid={
          bad || aria['aria-invalid'] === true || aria['aria-invalid'] === 'true' ? true : undefined
        }
        onChange={(e) => {
          const next = maskDateTyping(e.target.value);
          setText(next);
          if (next.length === 10 || next === '') commit(next);
        }}
        onBlur={(e: FocusEvent<HTMLInputElement>) => {
          commit(e.target.value);
          onBlur?.();
        }}
      />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label={t('common.openCalendar')}
            className="flex w-10 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-bg-raised text-fg-muted hover:border-white/20 hover:text-fg disabled:opacity-60 [@media(pointer:coarse)]:w-11"
          >
            <CalendarDays className="size-4" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end">
          <Calendar
            value={value}
            min={min}
            max={max}
            timeZone={PLATFORM_TIMEZONE}
            onPick={(d) => {
              setText(isoDateToDisplay(d));
              setBad(false);
              onChange(d);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

export interface TimeInputProps extends A11yProps {
  /** "HH:mm" yoki "". */
  value: string;
  onChange: (value: string) => void;
}

/** Vaqt: 24 soatlik `HH:mm`. */
export function TimeInput({
  value,
  onChange,
  id,
  name,
  disabled,
  className,
  ...aria
}: TimeInputProps) {
  const { t } = useI18n();
  const [text, setText] = useState(value);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (normalizeTime(text) !== value) {
      setText(value);
      setBad(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const commit = (s: string) => {
    const v = normalizeTime(s);
    if (v === null) return setBad(true);
    setBad(false);
    if (v !== s) setText(v);
    if (v !== value) onChange(v);
  };
  return (
    <Input
      id={id}
      name={name}
      disabled={disabled}
      inputMode="numeric"
      autoComplete="off"
      placeholder={t('common.timePlaceholder')}
      value={text}
      maxLength={5}
      className={cn('w-24 tabular-nums', className)}
      {...aria}
      aria-invalid={
        bad || aria['aria-invalid'] === true || aria['aria-invalid'] === 'true' ? true : undefined
      }
      onChange={(e) => {
        const next = maskTimeTyping(e.target.value);
        setText(next);
        if (next.length === 5) commit(next);
      }}
      onBlur={(e) => commit(e.target.value)}
    />
  );
}

export interface DateTimeInputProps extends A11yProps {
  /** ISO payt (UTC) yoki "". Ko'rsatish va kiritish — `timeZone` (standart: platforma, Asia/Tashkent). */
  value: string;
  onChange: (iso: string) => void;
  /** Kalendardagi eng kichik/katta sana ("YYYY-MM-DD", mintaqada). */
  minDate?: string;
  maxDate?: string;
  timeZone?: string;
  /** Mintaqa yorlig'i ko'rsatilsinmi ("Toshkent vaqti"). Standart true. */
  showZone?: boolean;
  /** Vaqt bo'sh bo'lsa — shu (standart "00:00"). */
  defaultTime?: string;
}

/** Sana + vaqt: platforma mintaqasida talqin qilinadi va ko'rsatiladi. */
export function DateTimeInput({
  value,
  onChange,
  minDate,
  maxDate,
  timeZone = PLATFORM_TIMEZONE,
  showZone = true,
  defaultTime = '00:00',
  id,
  name,
  disabled,
  className,
  ...aria
}: DateTimeInputProps) {
  const { t } = useI18n();
  const parts = zonedParts(value, timeZone);
  const [date, setDate] = useState(parts.date);
  const [time, setTime] = useState(parts.time);
  useEffect(() => {
    const p = zonedParts(value, timeZone);
    if (
      zonedToIso(date, time || defaultTime, timeZone) !==
      (value ? new Date(value).toISOString() : '')
    ) {
      setDate(p.date);
      setTime(p.time);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, timeZone]);
  const emit = (d: string, tm: string) => {
    if (!d) return onChange('');
    const iso = zonedToIso(d, tm || defaultTime, timeZone);
    if (iso) onChange(iso);
  };
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      <DateInput
        id={id}
        name={name}
        disabled={disabled}
        value={date}
        min={minDate}
        max={maxDate}
        className="min-w-0 flex-1 basis-40"
        {...aria}
        onChange={(d) => {
          setDate(d);
          emit(d, time);
        }}
      />
      <TimeInput
        disabled={disabled}
        value={time}
        aria-label={
          aria['aria-label'] ? `${aria['aria-label']} — ${t('common.time')}` : t('common.time')
        }
        aria-invalid={aria['aria-invalid']}
        onChange={(tm) => {
          setTime(tm);
          emit(date, tm);
        }}
      />
      {showZone && <span className="text-xs text-fg-subtle">{t('common.platformTimeZone')}</span>}
    </div>
  );
}
