'use client';

import { Check, Moon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { IconButton } from '@/components/ui/icon-button';
import { cn } from '@/lib/utils/cn';
import type { SleepTimerValue } from '@/stores/player';
import { getPlayerStore, usePlayer } from '@/stores/player-instance';
import { toast } from '@/stores/toast';

export const SLEEP_OPTIONS = [5, 15, 30, 45, 60, 90] as const;

/** Qolgan daqiqalar (yuqoriga yaxlitlangan). */
export const minutesLeft = (endsAt: number, now: number) =>
  Math.max(0, Math.ceil((endsAt - now) / 60_000));

/** Uyqu taymeri: tanlangan vaqtdan yoki joriy trek tugagach ijro to'xtaydi. */
export function SleepTimerButton({
  className,
  placement = 'top',
}: {
  className?: string;
  placement?: 'top' | 'bottom';
}) {
  const t = useTranslations('sleep');
  const endsAt = usePlayer((s) => s.sleepEndsAt);
  const atEnd = usePlayer((s) => s.sleepAtTrackEnd);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const active = endsAt !== null || atEnd;

  useEffect(() => {
    if (!endsAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, [endsAt]);

  useEffect(() => {
    if (!open) return;
    const el = ref.current;
    const items = () => [...(el?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    requestAnimationFrame(() =>
      (items().find((x) => x.getAttribute('aria-checked') === 'true') ?? items()[0])?.focus(),
    );
    const onKey = (e: KeyboardEvent) => {
      const list = items();
      const i = list.indexOf(document.activeElement as HTMLElement);
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        btn.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        list[(i + 1) % list.length]?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        list[(i - 1 + list.length) % list.length]?.focus();
      } else if (e.key === 'Tab') {
        setOpen(false);
      }
    };
    const onDown = (e: PointerEvent) => {
      if (el && !el.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);

  const choose = (v: SleepTimerValue) => {
    getPlayerStore().getState().setSleepTimer(v);
    setOpen(false);
    btn.current?.focus();
    toast({
      message:
        v === null ? t('cancelled') : v === 'track' ? t('setTrack') : t('set', { minutes: v }),
    });
  };

  const label = endsAt
    ? t('activeMinutes', { minutes: minutesLeft(endsAt, now) })
    : atEnd
      ? t('activeTrack')
      : t('title');

  const item = (key: string, text: string, checked: boolean, v: SleepTimerValue) => (
    <button
      key={key}
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      onClick={() => choose(v)}
      className="flex w-full items-center justify-between gap-6 rounded-md px-3 py-2 text-left text-sm hover:bg-white/8 focus-visible:bg-white/8 focus-visible:outline-none"
    >
      {text}
      {checked && <Check className="size-4 text-accent" aria-hidden />}
    </button>
  );

  return (
    <div ref={ref} className={cn('relative', className)}>
      <IconButton
        ref={btn}
        label={label}
        size="sm"
        active={active}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        tooltip={open ? 'none' : 'top'}
        onClick={() => setOpen((o) => !o)}
      >
        <Moon className={cn('size-[18px]', active && 'fill-current')} aria-hidden />
        {endsAt && (
          <span
            aria-hidden
            className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-accent px-1 text-[10px] font-bold leading-4 text-on-accent"
          >
            {minutesLeft(endsAt, now)}
          </span>
        )}
      </IconButton>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={t('title')}
          className={cn(
            'absolute right-0 z-[60] w-56 rounded-xl border border-white/10 bg-elevated p-1.5 text-fg shadow-pop',
            placement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
          )}
        >
          <p className="px-3 pb-1 pt-1.5 text-xs font-semibold uppercase tracking-wide text-fg-3">
            {t('title')}
          </p>
          {SLEEP_OPTIONS.map((m) => item(String(m), t('minutes', { minutes: m }), false, m))}
          {item('track', t('endOfTrack'), atEnd, 'track')}
          {active && item('off', t('off'), false, null)}
        </div>
      )}
    </div>
  );
}
