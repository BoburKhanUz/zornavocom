'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleMinus, Lock, SkipForward, SlidersHorizontal, ThumbsDown } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { hexToRgb, oqimSky, skyKeyOf, type OqimSkyKey } from '@zornavo/brand';
import {
  OQIM_ACTIVITIES,
  OQIM_DEFAULT_SETTINGS,
  type OqimActivity,
  type OqimSettings,
} from '@zornavo/shared';
import { CoverImage } from '@/components/ui/cover-image';
import { PlayPauseIcon } from '@/components/ui/play-button';
import { api } from '@/lib/api';
import { ApiError } from '@/lib/api/errors';
import { cn } from '@/lib/utils/cn';
import { getPlayerStore, usePlayer } from '@/stores/player-instance';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';
import { useOqimReject } from './oqim-actions';
import { ACTIVITY_ICONS } from './oqim-icons';
import { oqimSummary, relaxedText } from './oqim-labels';
import { OqimSettingsSheet } from './oqim-settings-sheet';
import { isOqimPlaying, startOqim, useOqim } from './oqim-store';
import { useCoverPalette } from './sky/cover-palette';
import { OqimSky } from './sky/oqim-sky';
import { useOqimAccess } from './use-oqim-access';

const METER_BARS = 28;

/** Yorqin palitralarda (Dam olish, Oltin) matn ostidagi parda qalinroq — AA kontrast (≥ 4.5:1) saqlanadi. */
function scrimAlpha(key: OqimSkyKey): number {
  const p = oqimSky[key];
  const lum = (hex: string) => {
    const [r, g, b] = hexToRgb(hex).map((c) =>
      c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
    ) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  return Math.min(0.72, 0.32 + 0.6 * Math.max(lum(p.glow), lum(p.wave)));
}
const glass = 'border border-white/15 bg-white/[0.08] backdrop-blur-xl backdrop-saturate-150';
const glassBtn = cn(
  glass,
  'inline-flex size-12 shrink-0 items-center justify-center rounded-full text-white transition-[background-color,transform] duration-150 hover:bg-white/15 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
);

/**
 * Bosh sahifa: "Mening to'lqinim" — "Kayfiyat osmoni". To'liq kenglikdagi jonli osmon (WebGL, palitra
 * mashg'ulot/kayfiyat va joriy muqovadan), oltin "Tinglash" tugmasi, ijroda shisha karta, bir bosishda
 * mashg'ulotni almashtiradigan shisha chiplar va sozlash paneli.
 */
export function OqimHero() {
  const t = useTranslations('oqim');
  const router = useRouter();
  const qc = useQueryClient();
  const access = useOqimAccess();
  const { sessionId, settings, relaxed, starting, set } = useOqim();
  const active = usePlayer((s) => isOqimPlaying(s) && s.queue.length > 0);
  const playing = usePlayer((s) => s.isPlaying) && active;
  const track = usePlayer((s) => (active ? (s.queue[s.index]?.track ?? null) : null));
  const cover = useCoverPalette(track?.coverUrl);
  const reject = useOqimReject();
  const [sheet, setSheet] = useState(false);
  const [noMatch, setNoMatch] = useState(false);
  const locked = access.authed && !access.loading && !access.canPlay;

  const prefs = useQuery({
    queryKey: ['oqim', 'preferences'],
    queryFn: () => api.oqim.preferences(),
    enabled: access.authed && access.canPlay,
    staleTime: 10 * 60_000,
  });
  useEffect(() => {
    // Oxirgi tanlov tiklanadi (sessiya hali boshlanmagan bo'lsa).
    if (prefs.data && !useOqim.getState().sessionId) set({ settings: prefs.data.settings });
  }, [prefs.data, set]);

  const begin = async (s: OqimSettings) => {
    if (!access.authed) return useUi.getState().openLogin('play');
    setNoMatch(false);
    try {
      const r = await startOqim(s);
      if (r.count === 0) setNoMatch(true);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'PREMIUM_REQUIRED') router.push('/premium');
      else toast({ message: t('startError'), tone: 'error' });
    }
  };

  const onMain = () => {
    if (locked) return router.push('/premium');
    if (active) return void getPlayerStore().getState().togglePlay();
    void begin(access.canTune ? settings : OQIM_DEFAULT_SETTINGS);
  };

  /** Bir bosishda mashg'ulot: ijroda — oqim yangi sozlama bilan qayta boshlanadi, aks holda tanlov saqlanadi. */
  const pickActivity = (a: OqimActivity) => {
    if (!access.authed) return useUi.getState().openLogin('play');
    if (!access.canTune) {
      toast({
        message: t('lockedTune'),
        action: { label: t('getPremium'), onClick: () => router.push('/premium') },
      });
      return;
    }
    const next: OqimSettings = { ...settings, activity: settings.activity === a ? null : a };
    set({ settings: next });
    if (active) return void begin(next);
    void api.oqim
      .savePreferences(next)
      .then((p) => qc.setQueryData(['oqim', 'preferences'], p))
      .catch(() => undefined);
  };

  const effective = access.canTune ? settings : OQIM_DEFAULT_SETTINGS;
  const skyKey = skyKeyOf(locked ? null : effective.activity);
  const chips = oqimSummary(effective, t);
  const label = locked ? t('locked') : active ? (playing ? t('pause') : t('resume')) : t('play');
  const scrim = scrimAlpha(skyKey);
  const state = locked ? 'locked' : active ? (playing ? 'playing' : 'paused') : 'idle';

  // Mobil: tanlangan chip gorizontal qatorda ko'rinib tursin (sahifani vertikal siljitmasdan).
  const chipRow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = chipRow.current;
    const on = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && on && row.scrollWidth > row.clientWidth)
      row.scrollLeft = Math.max(0, on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2);
  }, [effective.activity]);

  // Kartadagi daraja indikatori — React qayta chizilmasdan, to'g'ridan-to'g'ri DOM (har kadr).
  const meter = useRef<HTMLDivElement>(null);
  const onFrame = useCallback((spec: Float32Array) => {
    const el = meter.current;
    if (!el) return;
    const bars = el.children;
    for (let i = 0; i < bars.length; i++) {
      const v = Math.sqrt(spec[Math.floor((i * 24) / bars.length)] ?? 0);
      (bars[i] as HTMLElement).style.transform = `scaleY(${(0.15 + v * 0.85).toFixed(3)})`;
    }
  }, []);

  return (
    <section
      aria-labelledby="oqim-title"
      data-testid="oqim-hero"
      data-state={state}
      data-sky={skyKey}
      className="relative isolate -mx-4 flex min-h-[540px] flex-col overflow-hidden bg-[#09090b] md:-mx-6 md:h-[72vh] md:max-h-[720px] md:min-h-[560px] lg:-mx-8"
    >
      <OqimSky
        skyKey={skyKey}
        cover={cover}
        playing={playing}
        paused={active && !playing}
        onFrame={active ? onFrame : undefined}
        className="-z-10"
      />
      {/* O'qilish uchun parda: matn ostida yumshoq qorong'ilik (AA kontrast), pastda sahifa foniga o'tish */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background: `radial-gradient(60% 50% at 50% 40%, rgb(9 9 11 / ${scrim}) 0%, rgb(9 9 11 / ${(scrim * 0.3).toFixed(2)}) 70%, transparent 100%), linear-gradient(to bottom, #09090b 0%, transparent 14%, transparent 66%, #09090b 100%)`,
        }}
      />

      <div className="relative flex flex-1 flex-col items-center px-5 pb-8 pt-8 text-center md:px-8 md:pb-6 md:pt-14">
        {active ? (
          <div
            className={cn(
              glass,
              'flex w-full max-w-3xl flex-col gap-5 rounded-[28px] bg-black/40 p-4 text-left sm:flex-row sm:items-center sm:gap-7 sm:p-6',
            )}
            data-testid="oqim-card"
          >
            <CoverImage
              src={track?.coverUrl}
              alt=""
              rounded="lg"
              priority
              className="w-full shrink-0 shadow-[0_24px_60px_rgb(0_0_0/0.5)] sm:w-56 max-sm:aspect-[16/10]"
            />
            <div className="min-w-0 flex-1">
              <h2
                id="oqim-title"
                className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-white/90"
              >
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-full bg-accent shadow-[0_0_10px_var(--color-accent)]"
                />
                <span className="truncate">
                  {t('title')} · {t(`palette.${skyKey}`)}
                </span>
              </h2>
              <p className="sr-only">{t('playingNow')}</p>
              <p
                className="mt-3 truncate text-3xl font-black tracking-tight text-white sm:text-[42px] sm:leading-[1.05]"
                data-testid="oqim-track"
              >
                {track?.title}
              </p>
              <p className="mt-1 truncate text-base text-white/90 sm:text-lg">
                {track?.artists.map((a) => a.name).join(', ')}
              </p>
              <div
                role="group"
                aria-label={t('actionsLabel')}
                className="mt-5 flex items-center justify-between gap-3 sm:justify-start"
              >
                <button
                  type="button"
                  className={glassBtn}
                  aria-label={t('dislike')}
                  onClick={() => reject('dislike')}
                  data-testid="oqim-card-dislike"
                >
                  <ThumbsDown className="size-5" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={onMain}
                  aria-label={label}
                  aria-pressed={playing}
                  data-testid="oqim-play"
                  className="flex size-16 items-center justify-center rounded-full bg-accent text-on-accent shadow-[0_0_34px_rgb(250_204_21/0.45)] transition-transform duration-150 hover:scale-[1.04] active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
                >
                  <PlayPauseIcon playing={playing} className="size-7" />
                </button>
                <button
                  type="button"
                  className={glassBtn}
                  aria-label={t('next')}
                  onClick={() => void getPlayerStore().getState().next()}
                  data-testid="oqim-card-next"
                >
                  <SkipForward className="size-5" aria-hidden />
                </button>
                <button
                  type="button"
                  className={glassBtn}
                  aria-label={t('less')}
                  onClick={() => reject('less_like_this')}
                  data-testid="oqim-card-less"
                >
                  <CircleMinus className="size-5" aria-hidden />
                </button>
              </div>
              <div ref={meter} aria-hidden className="mt-5 flex h-6 items-center gap-1 sm:h-7">
                {Array.from({ length: METER_BARS }, (_, i) => (
                  <i
                    key={i}
                    className="block h-full flex-1 origin-center scale-y-[0.15] rounded-sm bg-gradient-to-b from-[#fde68a] to-accent opacity-85"
                  />
                ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-white/90 [text-shadow:0_1px_8px_rgb(0_0_0/0.5)]">
              <span
                aria-hidden
                className="size-2 rounded-full bg-accent shadow-[0_0_10px_var(--color-accent)]"
              />
              {locked ? t('locked') : t(`palette.${skyKey}`)}
            </p>
            <h2
              id="oqim-title"
              className="mt-4 text-balance text-5xl font-black leading-[0.95] tracking-[-0.045em] text-white [text-shadow:0_4px_40px_rgb(0_0_0/0.35)] sm:text-7xl lg:text-[88px]"
            >
              {t('title')}
            </h2>
            <p className="mt-4 max-w-md text-base font-medium text-white/90 [text-shadow:0_1px_10px_rgb(0_0_0/0.55)] sm:text-lg">
              {locked ? t('lockedHint') : t('subtitle')}
            </p>
            <button
              type="button"
              onClick={onMain}
              disabled={starting || access.loading}
              data-testid="oqim-play"
              className="group mt-8 flex h-[72px] items-center gap-4 rounded-full bg-accent py-2 pl-2 pr-8 text-on-accent shadow-[0_0_0_8px_rgb(250_204_21/0.16),0_18px_50px_rgb(0_0_0/0.4),0_0_60px_rgb(250_204_21/0.35)] transition-transform duration-150 hover:scale-[1.03] active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[10px] focus-visible:outline-white disabled:opacity-80 motion-safe:animate-[zn-breathe_3.6s_ease-in-out_infinite] sm:h-20"
            >
              <span className="flex size-14 items-center justify-center rounded-full bg-[#09090b] text-accent sm:size-16">
                {locked ? (
                  <Lock className="size-6" aria-hidden />
                ) : (
                  <PlayPauseIcon playing={false} className="ml-0.5 size-6 sm:size-7" />
                )}
              </span>
              {/* Nom ko'rinadigan matndan boshlanadi (WCAG 2.5.3 "Label in Name"): "Tinglash — Mening toʻlqinimni boshlash". */}
              <span className="text-xl font-extrabold tracking-tight sm:text-[22px]">
                {locked ? t('locked') : t('apply')}
                {!locked && <span className="sr-only"> — {label}</span>}
              </span>
            </button>
            {locked && (
              <Link
                href="/premium"
                className="mt-4 text-sm font-semibold text-accent underline-offset-4 hover:underline"
                data-testid="oqim-premium-cta"
              >
                {t('getPremium')}
              </Link>
            )}
            {!locked && (
              <ul
                className="mt-6 flex max-w-xl flex-wrap justify-center gap-x-3 gap-y-1 text-sm font-medium text-white/85 [text-shadow:0_1px_8px_rgb(0_0_0/0.6)]"
                aria-label={t('settingsTitle')}
              >
                {(chips.length ? chips : [t('summaryDefault')]).map((c, i) => (
                  <li key={c} className="flex items-center gap-3">
                    {i > 0 && <span aria-hidden className="size-1 rotate-45 bg-accent/80" />}
                    {c}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {!locked && (
          <div className="mt-8 flex w-full flex-col items-center gap-3 md:mt-auto md:pt-6">
            {noMatch ? (
              <div
                role="status"
                className={cn(glass, 'max-w-sm rounded-2xl bg-black/40 p-4 text-sm')}
                data-testid="oqim-no-match"
              >
                <p className="font-semibold">{t('noMatch')}</p>
                <p className="mt-1 text-white/85">{t('noMatchHint')}</p>
                <button
                  type="button"
                  className="mt-2 text-sm font-semibold text-accent underline-offset-4 hover:underline"
                  onClick={() => void begin(OQIM_DEFAULT_SETTINGS)}
                >
                  {t('reset')}
                </button>
              </div>
            ) : (
              sessionId &&
              active &&
              relaxed.length > 0 && (
                <p
                  role="status"
                  className={cn(
                    glass,
                    'max-w-md rounded-full bg-black/40 px-4 py-1.5 text-xs text-white/90',
                  )}
                  data-testid="oqim-relaxed"
                >
                  {relaxedText(relaxed, t)}
                </p>
              )
            )}
            <div
              ref={chipRow}
              role="group"
              aria-label={t('quickActivity')}
              className="relative -mx-5 flex w-[calc(100%+2.5rem)] gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] md:mx-0 md:w-full md:flex-wrap md:px-1 md:justify-center md:overflow-visible [&::-webkit-scrollbar]:hidden"
              data-testid="oqim-chips"
            >
              {OQIM_ACTIVITIES.map((a) => {
                const Icon = ACTIVITY_ICONS[a];
                const on = effective.activity === a;
                return (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={on}
                    disabled={starting}
                    onClick={() => pickActivity(a)}
                    data-testid={`oqim-chip-${a}`}
                    className={cn(
                      'inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-[background-color,color,box-shadow] duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
                      on
                        ? 'bg-accent text-on-accent shadow-[0_6px_24px_rgb(250_204_21/0.35)]'
                        : cn(glass, 'bg-black/25 text-white hover:bg-white/15'),
                    )}
                  >
                    <Icon className="size-4" aria-hidden />
                    {t(`activity.${a}`)}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() =>
                  access.authed ? setSheet(true) : useUi.getState().openLogin('play')
                }
                className={cn(
                  glass,
                  'inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-black/25 px-4 text-sm font-semibold text-white hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
                )}
                data-testid="oqim-tune"
              >
                <SlidersHorizontal className="size-4 text-accent" aria-hidden />
                {t('tune')}
                {!access.canTune && <Lock className="size-3.5 text-accent" aria-hidden />}
              </button>
            </div>
          </div>
        )}
      </div>
      <OqimSettingsSheet
        open={sheet}
        onClose={() => setSheet(false)}
        canTune={access.canTune}
        initial={settings}
        onApply={(s) => {
          setSheet(false);
          void begin(s);
        }}
      />
    </section>
  );
}
