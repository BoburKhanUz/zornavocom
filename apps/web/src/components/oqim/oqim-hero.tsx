'use client';

import { useQuery } from '@tanstack/react-query';
import { Lock, SlidersHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { OQIM_DEFAULT_SETTINGS, type OqimSettings } from '@zornavo/shared';
import { buttonClass } from '@/components/ui/button';
import { PlayPauseIcon } from '@/components/ui/play-button';
import { api } from '@/lib/api';
import { ApiError } from '@/lib/api/errors';
import { cn } from '@/lib/utils/cn';
import { getPlayerStore, usePlayer } from '@/stores/player-instance';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';
import { oqimSummary, relaxedText } from './oqim-labels';
import { OqimRings } from './oqim-rings';
import { OqimSettingsSheet } from './oqim-settings-sheet';
import { isOqimPlaying, startOqim, useOqim } from './oqim-store';
import { useOqimAccess } from './use-oqim-access';

/** Bosh sahifa: markaziy oltin tugma — shaxsiy cheksiz oqim ("Mening to'lqinim"), sozlash va xulosa chiplari. */
export function OqimHero() {
  const t = useTranslations('oqim');
  const router = useRouter();
  const access = useOqimAccess();
  const { sessionId, settings, relaxed, starting, set } = useOqim();
  const active = usePlayer((s) => isOqimPlaying(s) && s.queue.length > 0);
  const playing = usePlayer((s) => s.isPlaying) && active;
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

  const chips = oqimSummary(access.canTune ? settings : OQIM_DEFAULT_SETTINGS, t);
  const label = locked ? t('locked') : active ? (playing ? t('pause') : t('resume')) : t('play');

  return (
    <section
      aria-labelledby="oqim-title"
      data-testid="oqim-hero"
      className="relative isolate overflow-hidden rounded-3xl border border-accent/15 bg-[#09090b]"
    >
      <div
        aria-hidden
        className="absolute inset-0 -z-10"
        style={{
          background:
            'radial-gradient(60% 90% at 50% 40%, rgb(250 204 21 / 0.16) 0%, transparent 65%), radial-gradient(40% 60% at 85% 100%, rgb(250 204 21 / 0.07) 0%, transparent 70%)',
        }}
      />
      <div className="flex flex-col items-center gap-5 px-6 py-8 text-center sm:py-10">
        <div>
          <h2 id="oqim-title" className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            {t('title')}
          </h2>
          <p className="mt-1 text-sm text-fg-2">{active ? t('playingNow') : t('subtitle')}</p>
        </div>

        <div className="relative my-3 size-28 sm:size-32">
          <OqimRings active={playing} />
          <button
            type="button"
            onClick={onMain}
            disabled={starting || access.loading}
            aria-label={label}
            aria-pressed={active ? playing : undefined}
            data-testid="oqim-play"
            className={cn(
              'relative flex size-full items-center justify-center rounded-full bg-accent text-on-accent shadow-[0_0_48px_rgb(250_204_21/0.35)] transition-transform duration-150 hover:scale-[1.03] active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent disabled:opacity-70',
              locked && 'bg-accent/90',
            )}
          >
            {locked ? (
              <Lock className="size-10" aria-hidden />
            ) : (
              <PlayPauseIcon playing={playing} className="size-12" />
            )}
          </button>
        </div>

        {locked ? (
          <div className="flex flex-col items-center gap-3">
            <p className="max-w-sm text-sm text-fg-2">{t('lockedHint')}</p>
            <Link href="/premium" className={buttonClass({ size: 'sm' })} data-testid="oqim-premium-cta">
              <Lock className="size-4" aria-hidden />
              {t('locked')}
            </Link>
          </div>
        ) : (
          <>
            <ul className="flex max-w-xl flex-wrap justify-center gap-2" aria-label={t('settingsTitle')}>
              {(chips.length ? chips : [t('summaryDefault')]).map((c) => (
                <li key={c} className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-fg-2">
                  {c}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => (access.authed ? setSheet(true) : useUi.getState().openLogin('play'))}
              className={buttonClass({ variant: 'outline', size: 'sm' })}
              data-testid="oqim-tune"
            >
              <SlidersHorizontal className="size-4" aria-hidden />
              {t('tune')}
              {!access.canTune && <Lock className="size-3.5 text-accent" aria-hidden />}
            </button>
            {noMatch ? (
              <div role="status" className="max-w-sm rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm" data-testid="oqim-no-match">
                <p className="font-semibold">{t('noMatch')}</p>
                <p className="mt-1 text-fg-2">{t('noMatchHint')}</p>
                <button
                  type="button"
                  className={cn(buttonClass({ variant: 'ghost', size: 'sm' }), 'mt-2 text-accent')}
                  onClick={() => void begin(OQIM_DEFAULT_SETTINGS)}
                >
                  {t('reset')}
                </button>
              </div>
            ) : (
              sessionId &&
              active &&
              relaxed.length > 0 && (
                <p role="status" className="max-w-md text-xs text-fg-3" data-testid="oqim-relaxed">
                  {relaxedText(relaxed, t)}
                </p>
              )
            )}
          </>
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
