'use client';

import { Check, Lock } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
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

function Chip({ selected, disabled, onClick, children }: { selected: boolean; disabled: boolean; onClick(): void; children: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onClick}
      className={cn(
        'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
        selected ? 'border-accent bg-accent/15 text-accent' : 'border-white/12 text-fg-2 hover:border-white/30 hover:text-fg',
        disabled && 'cursor-not-allowed opacity-50 hover:border-white/12 hover:text-fg-2',
      )}
    >
      {selected && <Check className="size-3.5" aria-hidden />}
      {children}
    </button>
  );
}

function Group({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <fieldset className="mt-5" aria-labelledby={id}>
      <legend id={id} className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-fg-3">
        {title}
      </legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

/** To'lqin sozlamalari: 4 guruh chiplar (har biri ixtiyoriy). `canTune: false` — chiplar qulflangan + Premium taklifi. */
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
  const toggle = <K extends 'moods' | 'languages'>(k: K, v: OqimSettings[K][number]) =>
    setS((p) => ({ ...p, [k]: (p[k] as string[]).includes(v) ? (p[k] as string[]).filter((x) => x !== v) : [...p[k], v] }));

  return (
    <Modal open={open} onClose={onClose} title={t('settingsTitle')} description={t('settingsHint')} className="sm:max-w-lg">
      <div data-testid="oqim-sheet">
        {locked && (
          <div className="mt-4 flex items-start gap-3 rounded-2xl border border-accent/30 bg-accent/10 p-3 text-sm" data-testid="oqim-tune-locked">
            <Lock className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <div className="min-w-0">
              <p>{t('lockedTune')}</p>
              <Link href="/premium" onClick={onClose} className="mt-1 inline-block font-semibold text-accent underline-offset-2 hover:underline">
                {t('getPremium')}
              </Link>
            </div>
          </div>
        )}
        <Group id="oqim-g-activity" title={t('groups.activity')}>
          {OQIM_ACTIVITIES.map((a) => (
            <Chip key={a} disabled={locked} selected={s.activity === a} onClick={() => setS((p) => ({ ...p, activity: p.activity === a ? null : a }))}>
              {t(`activity.${a}`)}
            </Chip>
          ))}
        </Group>
        <Group id="oqim-g-familiarity" title={t('groups.familiarity')}>
          {OQIM_FAMILIARITY.map((f) => (
            <Chip key={f} disabled={locked} selected={s.familiarity === f} onClick={() => setS((p) => ({ ...p, familiarity: f }))}>
              {t(`familiarity.${f}`)}
            </Chip>
          ))}
        </Group>
        <Group id="oqim-g-mood" title={t('groups.mood')}>
          {OQIM_MOODS.map((m) => (
            <Chip key={m} disabled={locked} selected={s.moods.includes(m)} onClick={() => toggle('moods', m)}>
              {t(`mood.${m}`)}
            </Chip>
          ))}
        </Group>
        <Group id="oqim-g-language" title={t('groups.language')}>
          {OQIM_LANGUAGES.map((l) => (
            <Chip key={l} disabled={locked} selected={s.languages.includes(l)} onClick={() => toggle('languages', l)}>
              {t(`language.${l}`)}
            </Chip>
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
          <button type="button" className={buttonClass({})} onClick={() => onApply(s)} data-testid="oqim-apply" data-autofocus>
            {t('apply')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
