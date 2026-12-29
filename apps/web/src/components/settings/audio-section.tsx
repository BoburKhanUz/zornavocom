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
import { RadioRow, Section, Switch } from './controls';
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
    autoplay,
    setAutoplay,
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
    <>
      <div role="radiogroup" aria-label={t('quality')}>
        <Section title={t('quality')} hint={t('qualityHint')}>
          {AUDIO_QUALITIES.map((q) => {
            const locked = !allowedQuality(q, maxQuality);
            return (
              <RadioRow
                key={q}
                testId={`quality-${q}`}
                active={q === audioQuality && !locked}
                locked={locked}
                label={t(`q.${q}`)}
                hint={t(`qDesc.${q}`)}
                badge={locked ? t(q === 'lossless' ? 'soon' : 'premium') : undefined}
                onClick={() =>
                  locked ? q !== 'lossless' && openPremiumUpsell('quality') : chooseQuality(q)
                }
              />
            );
          })}
        </Section>
      </div>

      <Section title={t('sound')}>
        <Switch
          checked={autoplay}
          onChange={setAutoplay}
          label={t('autoplay')}
          hint={t('autoplayHint')}
        />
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
        <div className="py-4">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor={crossfadeId} className="font-medium">
              {t('crossfade')}
            </label>
            <output
              htmlFor={crossfadeId}
              className="shrink-0 text-sm font-semibold tabular-nums text-fg-2"
            >
              {crossfadeSec === 0 ? t('off') : t('seconds', { count: crossfadeSec })}
            </output>
          </div>
          <p className="mt-0.5 text-sm text-fg-2">{t('crossfadeHint')}</p>
          <input
            id={crossfadeId}
            type="range"
            min={0}
            max={CROSSFADE_MAX_SEC}
            step={1}
            value={crossfadeSec}
            onChange={(e) => setCrossfade(Number(e.target.value))}
            aria-valuetext={crossfadeSec === 0 ? t('off') : t('seconds', { count: crossfadeSec })}
            className="zn-range zn-range-form mt-3 w-full"
            style={
              { '--fill': `${(crossfadeSec / CROSSFADE_MAX_SEC) * 100}%` } as React.CSSProperties
            }
          />
        </div>
        <div className="py-4">
          <p id={eqId} className="font-medium">
            {t('eq')}
          </p>
          <p className="mt-0.5 text-sm text-fg-2">{t('eqHint')}</p>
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
                  'h-9 rounded-full px-4 text-sm font-semibold transition-colors pointer-coarse:h-11',
                  eq === p
                    ? 'bg-accent text-on-accent'
                    : 'bg-white/[0.06] text-fg-2 hover:bg-white/10 hover:text-fg',
                )}
              >
                {t(`eqPresets.${p}`)}
              </button>
            ))}
          </div>
        </div>
      </Section>
    </>
  );
}
