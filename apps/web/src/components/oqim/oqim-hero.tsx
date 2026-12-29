'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, SkipForward, SlidersHorizontal, ThumbsDown } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { skyKeyOf } from '@zornavo/brand';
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
import { isOqimPlaying, startOqim, useOqim } from './oqim-store';
import { useCoverPalette } from './sky/cover-palette';
import { OqimSky } from './sky/oqim-sky';
import { useOqimAccess } from './use-oqim-access';

/** Sozlamalar oynasi faqat ochilganda yuklanadi. */
const OqimSettingsSheet = dynamic(
  () => import('./oqim-settings-sheet').then((x) => x.OqimSettingsSheet),
  { ssr: false },
);

const glass = 'border border-white/15 bg-black/30 backdrop-blur-xl backdrop-saturate-150';
const glassBtn = cn(
  glass,
  'inline-flex size-12 shrink-0 items-center justify-center rounded-full text-white transition-[background-color,transform] duration-150 hover:bg-white/15 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
);

/**
 * Bosh sahifa: "Mening to'lqinim". Fon ekran tepasidan (header ostidan) boshlanib sahifaga singib ketadi; markazda
 * bitta oltin tugma, undan ovozga qarab nur to'lqinlari taraladi. Ijroda shu joyga trek muqovasi chiqadi (ustida
 * pauza), qolgan joylashuv o'zgarmaydi; yonida "Yoqmadi" va "Keyingi" chiqadi. Trek nomi takrorlanmaydi — u pastdagi pleyerda.
 */
export function OqimHero({ greeting }: { greeting: string }) {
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
  const [sheetUsed, setSheetUsed] = useState(false);
  if (sheet && !sheetUsed) setSheetUsed(true);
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
  const state = locked ? 'locked' : active ? (playing ? 'playing' : 'paused') : 'idle';

  // Mobil: tanlangan chip gorizontal qatorda ko'rinib tursin (sahifani vertikal siljitmasdan).
  const chipRow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = chipRow.current;
    const on = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && on && row.scrollWidth > row.clientWidth)
      row.scrollLeft = Math.max(0, on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2);
  }, [effective.activity]);

  // Tugma atrofidagi halqa ovozga qarab kengayadi — React qayta chizilmasdan, to'g'ridan-to'g'ri DOM (har kadr).
  const halo = useRef<HTMLSpanElement>(null);
  const onFrame = useCallback((_: Float32Array, level: number) => {
    if (halo.current) halo.current.style.transform = `scale(${(1 + level * 0.3).toFixed(3)})`;
  }, []);

  return (
    <section
      aria-labelledby="oqim-title"
      data-testid="oqim-hero"
      data-state={state}
      data-sky={skyKey}
      className="relative isolate -mx-4 -mt-[calc(var(--header-h)+0.5rem)] flex flex-col overflow-hidden pt-[calc(var(--header-h)+0.5rem)] md:-mx-6 md:min-h-[600px] lg:-mx-8"
    >
      <OqimSky
        skyKey={skyKey}
        cover={cover}
        playing={playing}
        paused={active && !playing}
        onFrame={onFrame}
        className="-z-10"
      />
      {/* Fon chekkalari sahifa rangiga singadi: tepada header, pastda keyingi bo'lim. Matn ostida yumshoq soya (AA). */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            'radial-gradient(75% 24% at 50% 71%, rgb(9 9 11 / 0.62) 0%, rgb(9 9 11 / 0.4) 50%, transparent 100%), linear-gradient(to bottom, rgb(9 9 11 / 0.72) 0%, transparent 26%, transparent 58%, #09090b 97%)',
        }}
      />

      <p className="px-4 pt-1 text-xl font-bold tracking-tight text-white/90 md:px-6 md:text-2xl lg:px-8">
        {greeting}
      </p>

      <div className="flex flex-1 flex-col items-center justify-center px-5 pb-7 pt-3 text-center md:pb-10">
        <div
          role="group"
          aria-label={t('actionsLabel')}
          className="grid grid-cols-[3rem_auto_3rem] items-center gap-5 max-[359px]:gap-3 sm:gap-10"
        >
          {active ? (
            <button
              type="button"
              className={glassBtn}
              aria-label={t('dislike')}
              onClick={() => reject('dislike')}
              data-testid="oqim-card-dislike"
            >
              <ThumbsDown className="size-5" aria-hidden />
            </button>
          ) : (
            <span aria-hidden />
          )}
          {/* Balandlik doimiy: tinchda oltin tugma, ijroda shu joyda muqova — pastdagi matn va tugmalar sakramaydi. */}
          <span className="relative flex size-48 items-center justify-center max-[359px]:size-40 sm:size-60">
            <span
              ref={halo}
              aria-hidden
              className={cn(
                'absolute bg-accent/25 blur-[2px] transition-[border-radius,width,height] duration-300',
                active ? 'size-[88%] rounded-[28px]' : 'size-28 rounded-full sm:size-32',
              )}
            />
            {active && (
              <CoverImage
                key={track?.id}
                src={track?.coverUrl}
                alt=""
                rounded="lg"
                priority
                className="absolute! inset-0 rounded-3xl! shadow-[0_24px_60px_rgb(0_0_0/0.6)] motion-safe:animate-[zn-cover-in_.35s_ease-out]"
              />
            )}
            <button
              type="button"
              onClick={onMain}
              disabled={starting || access.loading}
              aria-label={label}
              aria-pressed={active ? playing : undefined}
              aria-busy={starting || undefined}
              data-testid="oqim-play"
              className={cn(
                'relative flex items-center justify-center rounded-full bg-gradient-to-b from-[#fde047] to-[#f5b800] text-on-accent transition-[width,height,transform,box-shadow] duration-300 hover:scale-[1.03] active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-white disabled:opacity-80',
                active
                  ? 'size-[72px] shadow-[inset_0_1px_0_rgb(255_255_255/0.55),0_10px_30px_rgb(0_0_0/0.5)]'
                  : 'size-28 shadow-[inset_0_1px_0_rgb(255_255_255/0.55),0_18px_50px_rgb(0_0_0/0.45),0_0_70px_rgb(250_204_21/0.45)] sm:size-32',
              )}
            >
              {locked ? (
                <Lock className="size-10" aria-hidden />
              ) : (
                <PlayPauseIcon
                  playing={playing}
                  className={cn(active ? 'size-8' : 'size-12 sm:size-14', !playing && 'ml-1')}
                />
              )}
            </button>
          </span>
          {active ? (
            <button
              type="button"
              className={glassBtn}
              aria-label={t('next')}
              onClick={() => void getPlayerStore().getState().next()}
              data-testid="oqim-card-next"
            >
              <SkipForward className="size-5" aria-hidden />
            </button>
          ) : (
            <span aria-hidden />
          )}
        </div>
        <h2
          id="oqim-title"
          className="relative mt-6 text-balance text-[clamp(32px,10.6vw,42px)] font-black leading-none tracking-[-0.04em] text-white [text-shadow:0_2px_24px_rgb(0_0_0/0.45)] sm:text-6xl lg:text-7xl"
        >
          {t('title')}
        </h2>
        {locked ? (
          <p className="mt-3 max-w-md text-[15px] font-medium text-white/85 [text-shadow:0_1px_10px_rgb(0_0_0/0.6)] sm:text-lg">
            {t('lockedHint')}
          </p>
        ) : (
          <button
            type="button"
            onClick={() => (access.authed ? setSheet(true) : useUi.getState().openLogin('play'))}
            className="mt-5 inline-flex h-12 max-w-full items-center gap-2.5 rounded-full border border-white/20 bg-white/[0.14] px-6 text-base font-semibold text-white backdrop-blur-xl transition-[background-color,transform] duration-150 hover:bg-white/20 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            data-testid="oqim-tune"
          >
            {access.canTune ? (
              <SlidersHorizontal className="size-[18px] shrink-0 text-accent" aria-hidden />
            ) : (
              <Lock className="size-4 shrink-0 text-accent" aria-hidden />
            )}
            {/* Filtr tanlangan bo'lsa, tugmaning o'zida ko'rinadi: "Sport · Energik". */}
            {chips.length > 0 && <span className="sr-only">{t('tune')}: </span>}
            <span className="truncate">{chips.length ? chips.join(' · ') : t('tune')}</span>
          </button>
        )}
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
          <div className="mt-7 flex w-full flex-col items-center gap-3">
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
            </div>
          </div>
        )}
      </div>
      {sheetUsed && (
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
      )}
    </section>
  );
}
