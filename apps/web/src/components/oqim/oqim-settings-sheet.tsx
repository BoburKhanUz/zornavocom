'use client';

import { Check, Lock, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { oqimSky, skyKeyOf } from '@zornavo/brand';
import {
  OQIM_ACTIVITIES,
  OQIM_DEFAULT_SETTINGS,
  OQIM_FAMILIARITY,
  OQIM_LANGUAGES,
  OQIM_MOODS,
  type OqimSettings,
} from '@zornavo/shared';
import { buttonClass } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { cn } from '@/lib/utils/cn';
import { ACTIVITY_ICONS, FAMILIARITY_ICONS, LANGUAGE_ICONS, MOOD_ICONS } from './oqim-icons';
import { oqimSummary } from './oqim-labels';
import { OqimSky } from './sky/oqim-sky';

function Card({
  selected,
  disabled,
  onClick,
  icon,
  label,
}: {
  selected: boolean;
  disabled: boolean;
  onClick(): void;
  icon: LucideIcon | string;
  label: string;
}) {
  const Icon = typeof icon === 'string' ? null : icon;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onClick}
      className={cn(
        'relative flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-1 py-2 text-center text-xs font-semibold leading-tight transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
        selected
          ? 'border-accent/80 bg-accent/10 text-fg'
          : 'border-white/8 bg-white/[0.04] text-fg-2 hover:border-white/25 hover:text-fg',
        disabled && 'cursor-not-allowed opacity-50 hover:border-white/8 hover:text-fg-2',
      )}
    >
      <span
        className={cn(
          'flex size-8 items-center justify-center rounded-lg',
          selected ? 'bg-accent text-on-accent' : 'bg-white/[0.06]',
        )}
      >
        {Icon ? (
          <Icon className="size-4" aria-hidden />
        ) : (
          <span className="text-[11px] font-extrabold">{icon as string}</span>
        )}
      </span>
      {label}
      {selected && (
        <span aria-hidden className="absolute right-2 top-2 size-1.5 rounded-full bg-accent" />
      )}
    </button>
  );
}

/** "Bayram/Toʻy" kabi yorliqlar tor plitkada so'z o'rtasida emas, "/" dan keyin bo'linsin. */
export const breakAfterSlash = (label: string) => label.replace(/\//g, '/\u200B');

function Group({
  id,
  title,
  value,
  children,
  className,
  'data-testid': testId,
}: {
  id: string;
  title: string;
  value?: string;
  children: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}) {
  return (
    <fieldset className="mt-5 min-w-0" aria-labelledby={id}>
      <legend
        id={id}
        className="mb-2 flex w-full items-baseline justify-between text-xs font-bold uppercase tracking-[0.12em] text-fg-3"
      >
        {title}
        {value && (
          <span className="text-xs font-medium normal-case tracking-normal text-fg-2">{value}</span>
        )}
      </legend>
      <div className={className} data-testid={testId}>
        {children}
      </div>
    </fieldset>
  );
}

/** To'lqin sozlamalari: jonli kayfiyat ko'rinishi, rangli mashg'ulot plitkalari va ikonkali kartalar (har bir guruh ixtiyoriy). `canTune: false` — chiplar qulflangan + Premium taklifi. */
export function OqimSettingsSheet({
  open,
  onClose,
  canTune,
  initial,
  onApply,
}: {
  open: boolean;
  onClose(): void;
  canTune: boolean;
  initial: OqimSettings;
  onApply(s: OqimSettings): void;
}) {
  const t = useTranslations('oqim');
  const [s, setS] = useState<OqimSettings>(initial);
  useEffect(() => {
    if (open) setS(canTune ? initial : OQIM_DEFAULT_SETTINGS);
  }, [open, initial, canTune]);
  const locked = !canTune;
  const summary = oqimSummary(s, t);
  const toggle = <K extends 'moods' | 'languages'>(k: K, v: OqimSettings[K][number]) =>
    setS((p) => ({
      ...p,
      [k]: (p[k] as string[]).includes(v)
        ? (p[k] as string[]).filter((x) => x !== v)
        : [...p[k], v],
    }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('settingsTitle')}
      description={t('settingsHint')}
      className="border-white/12 bg-[#0e0e11]/90 backdrop-blur-2xl sm:max-w-xl"
    >
      <div data-testid="oqim-sheet">
        {locked && (
          <div
            className="mt-4 flex items-start gap-3 rounded-2xl border border-accent/30 bg-accent/10 p-3 text-sm"
            data-testid="oqim-tune-locked"
          >
            <Lock className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <div className="min-w-0">
              <p>{t('lockedTune')}</p>
              <Link
                href="/premium"
                onClick={onClose}
                className="mt-1 inline-block font-semibold text-accent underline-offset-2 hover:underline"
              >
                {t('getPremium')}
              </Link>
            </div>
          </div>
        )}
        <div
          className="relative mt-5 h-20 overflow-hidden rounded-2xl border border-white/12"
          data-testid="oqim-preview"
        >
          <OqimSky skyKey={skyKeyOf(s.activity)} playing audio={false} quality={0.6} />
          <div className="absolute inset-y-0 left-0 flex flex-col justify-center bg-gradient-to-r from-black/55 to-transparent px-4 pr-16 [text-shadow:0_1px_8px_rgb(0_0_0/0.6)]">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-white/90">
              {t('preview')}
            </p>
            <p className="text-lg font-extrabold text-white" aria-live="polite">
              {t(`palette.${skyKeyOf(s.activity)}`)}
            </p>
            {summary.length > 0 && (
              <p className="truncate text-xs text-white/90">{summary.join(' · ')}</p>
            )}
          </div>
        </div>
        <Group
          id="oqim-g-activity"
          title={t('groups.activity')}
          value={s.activity ? t(`activity.${s.activity}`) : t('any')}
          // 7 ta plitka: gorizontal (yashirin scrollbar) lenta oxirgilarini kesib qo'yardi — endi qatorlarga o'raladi.
          className="grid grid-cols-4 gap-2 py-1 max-[359px]:grid-cols-3"
          data-testid="oqim-activities"
        >
          {OQIM_ACTIVITIES.map((a) => {
            const Icon = ACTIVITY_ICONS[a];
            const p = oqimSky[a];
            const on = s.activity === a;
            return (
              <button
                key={a}
                type="button"
                role="checkbox"
                aria-checked={on}
                aria-disabled={locked || undefined}
                onClick={
                  locked
                    ? undefined
                    : () => setS((x) => ({ ...x, activity: x.activity === a ? null : a }))
                }
                className={cn(
                  'relative flex h-[96px] min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-white/12 p-2 sm:p-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                  on &&
                    'border-accent shadow-[0_0_0_1px_var(--color-accent),0_6px_24px_rgb(250_204_21/0.25)]',
                  locked && 'cursor-not-allowed opacity-50',
                )}
                style={{
                  background: `radial-gradient(120% 90% at 20% 0, ${p.glow}, transparent 70%), radial-gradient(110% 90% at 100% 100%, ${p.wave}, transparent 70%), ${p.base}`,
                }}
              >
                <span
                  aria-hidden
                  className="absolute inset-0 bg-gradient-to-b from-transparent from-30% to-black/60"
                />
                <span className="relative flex size-8 items-center justify-center rounded-lg bg-black/35 text-white">
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="relative break-words text-xs font-bold leading-tight text-white sm:text-[13px] [text-shadow:0_1px_6px_rgb(0_0_0/0.6)]">
                  {breakAfterSlash(t(`activity.${a}`))}
                </span>
                {on && (
                  <span
                    aria-hidden
                    className="absolute right-2 top-2 flex size-5 items-center justify-center rounded-full bg-accent text-on-accent"
                  >
                    <Check className="size-3.5" strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}
        </Group>
        <Group
          id="oqim-g-familiarity"
          title={t('groups.familiarity')}
          value={t(`familiarity.${s.familiarity}`)}
          className="grid grid-cols-4 gap-2 max-[359px]:grid-cols-2"
        >
          {OQIM_FAMILIARITY.map((f) => (
            <Card
              key={f}
              disabled={locked}
              selected={s.familiarity === f}
              onClick={() => setS((p) => ({ ...p, familiarity: f }))}
              icon={FAMILIARITY_ICONS[f]}
              label={t(`familiarity.${f}`)}
            />
          ))}
        </Group>
        <Group
          id="oqim-g-mood"
          title={t('groups.mood')}
          className="grid grid-cols-5 gap-2 max-[359px]:grid-cols-3"
        >
          {OQIM_MOODS.map((m) => (
            <Card
              key={m}
              disabled={locked}
              selected={s.moods.includes(m)}
              onClick={() => toggle('moods', m)}
              icon={MOOD_ICONS[m]}
              label={t(`mood.${m}`)}
            />
          ))}
        </Group>
        <Group
          id="oqim-g-language"
          title={t('groups.language')}
          className="grid grid-cols-4 gap-2 max-[359px]:grid-cols-2"
        >
          {OQIM_LANGUAGES.map((l) => (
            <Card
              key={l}
              disabled={locked}
              selected={s.languages.includes(l)}
              onClick={() => toggle('languages', l)}
              icon={LANGUAGE_ICONS[l]}
              label={t(`language.${l}`)}
            />
          ))}
        </Group>
        <div className="mt-7 flex items-center justify-between gap-3">
          <button
            type="button"
            className={buttonClass({ variant: 'ghost', size: 'sm' })}
            disabled={locked}
            onClick={() => setS(OQIM_DEFAULT_SETTINGS)}
          >
            {t('reset')}
          </button>
          <button
            type="button"
            className={buttonClass({})}
            onClick={() => onApply(s)}
            data-testid="oqim-apply"
            data-autofocus
          >
            {t('apply')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
