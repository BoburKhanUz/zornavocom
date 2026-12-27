'use client';

import { useQuery } from '@tanstack/react-query';
import { AUDIO_QUALITIES, type AudioQuality } from '@zornavo/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useId } from 'react';
import { api } from '@/lib/api';
import { CROSSFADE_MAX_SEC, EQ_PRESET_IDS, type EqPreset } from '@/lib/audio/dsp';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { useSettings } from '@/stores/settings';
import { toast } from '@/stores/toast';
import { Section, Switch } from './controls';
import { openPremiumUpsell } from '@/stores/free-tier';

const rank = (q: AudioQuality) => AUDIO_QUALITIES.indexOf(q);

/**
 * Sifat tanlovi tarif chegarasida: ruxsat etilmagan sifat qulflangan. Server baribir maksimal sifatdan
 * oshirmaydi (`/tracks/:id/stream` + `users.preferences.audioQuality`). Mehmon uchun — bepul tarif chegarasi.
 */
export function allowedQuality(q: AudioQuality, maxQuality: AudioQuality | undefined): boolean {
  if (q === 'lossless') return maxQuality === 'lossless';
  return rank(q) <= rank(maxQuality ?? 'normal');
}

export function AudioSection() {
  const t = useTranslations('settings');
  const user = useAuth((s) => s.user);
  const {
    audioQuality,
    setAudioQuality,
    crossfadeSec,
    setCrossfade,
    gapless,
    setGapless,
    normalize,
    setNormalize,
    eq,
    setEq,
  } = useSettings();
  const ent = useQuery({
    queryKey: qk.entitlements,
    queryFn: () => api.entitlements(),
    enabled: Boolean(user),
    staleTime: 60_000,
  });
  const maxQuality = ent.data?.maxQuality;
  // Profilda saqlangan afzal sifat (boshqa qurilmada tanlangan bo'lishi mumkin) — qurilma sozlamasiga
  const savedQuality = user?.preferences?.audioQuality;
  useEffect(() => {
    if (savedQuality && savedQuality !== 'auto') setAudioQuality(savedQuality);
  }, [savedQuality, setAudioQuality]);
  const crossfadeId = useId();
  const eqId = useId();

  const chooseQuality = (q: AudioQuality) => {
    setAudioQuality(q);
    if (user)
      void api
        .updateMe({ audioQuality: q })
        .then(() => toast({ message: t('saved') }))
        .catch(() => toast({ message: t('saveFailed'), tone: 'error' }));
  };

  return (
    <Section title={t('audio')}>
      <p className="-mt-2 mb-4 text-sm text-fg-2">{t('qualityHint')}</p>
      <div role="radiogroup" aria-label={t('quality')} className="space-y-2">
        {AUDIO_QUALITIES.map((q) => {
          const locked = !allowedQuality(q, maxQuality);
          const active = q === audioQuality && !locked;
          return (
            <button
              key={q}
              type="button"
              role="radio"
              aria-checked={active}
              aria-disabled={locked}
              data-testid={`quality-${q}`}
              onClick={() =>
                locked ? q !== 'lossless' && openPremiumUpsell('quality') : chooseQuality(q)
              }
              className={cn(
                'flex min-h-14 w-full items-center gap-4 rounded-xl border px-4 py-2 text-left transition-colors',
                active ? 'border-accent bg-accent/10' : 'border-white/10',
                locked ? 'cursor-not-allowed opacity-60' : 'hover:border-white/25',
              )}
            >
              <span
                className={cn(
                  'flex size-5 shrink-0 items-center justify-center rounded-full border-2',
                  active ? 'border-accent' : 'border-white/30',
                )}
              >
                {active && <span className="size-2.5 rounded-full bg-accent" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{t(`q.${q}`)}</span>
                <span className="block text-sm text-fg-2">{t(`qDesc.${q}`)}</span>
              </span>
              {locked && (
                <span className="rounded-full bg-gradient-to-r from-accent to-accent-deep px-2.5 py-0.5 text-[11px] font-bold text-on-accent">
                  {q === 'lossless' ? t('soon') : t('premium')}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-6 space-y-5 border-t border-white/[0.06] pt-5">
        <Switch
          checked={normalize}
          onChange={setNormalize}
          label={t('normalize')}
          hint={t('normalizeHint')}
        />
        <Switch
          checked={gapless}
          onChange={setGapless}
          label={t('gapless')}
          hint={t('gaplessHint')}
        />
        <div>
          <div className="flex items-center justify-between gap-4">
            <label htmlFor={crossfadeId} className="font-medium">
              {t('crossfade')}
            </label>
            <output htmlFor={crossfadeId} className="text-sm tabular-nums text-fg-2">
              {crossfadeSec === 0 ? t('off') : t('seconds', { count: crossfadeSec })}
            </output>
          </div>
          <p className="mt-1 text-sm text-fg-2">{t('crossfadeHint')}</p>
          <input
            id={crossfadeId}
            type="range"
            min={0}
            max={CROSSFADE_MAX_SEC}
            step={1}
            value={crossfadeSec}
            onChange={(e) => setCrossfade(Number(e.target.value))}
            aria-valuetext={crossfadeSec === 0 ? t('off') : t('seconds', { count: crossfadeSec })}
            className="zn-range mt-3 w-full"
            style={
              { '--fill': `${(crossfadeSec / CROSSFADE_MAX_SEC) * 100}%` } as React.CSSProperties
            }
          />
        </div>
        <div>
          <p id={eqId} className="font-medium">
            {t('eq')}
          </p>
          <p className="mt-1 text-sm text-fg-2">{t('eqHint')}</p>
          <div role="radiogroup" aria-labelledby={eqId} className="mt-3 flex flex-wrap gap-2">
            {EQ_PRESET_IDS.map((p: EqPreset) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={eq === p}
                data-testid={`eq-${p}`}
                onClick={() => setEq(p)}
                className={cn(
                  'h-9 rounded-full border px-4 text-sm font-semibold transition-colors',
                  eq === p
                    ? 'border-accent bg-accent text-on-accent'
                    : 'border-white/15 text-fg-2 hover:border-white/30 hover:text-fg',
                )}
              >
                {t(`eqPresets.${p}`)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Section>
  );
}
