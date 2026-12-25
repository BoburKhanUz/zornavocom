import type { WaveSeed } from '@zornavo/shared';
import { isApiError } from '@/api/errors';
import { useFlag } from '@/features/listener/clientConfig';
import { logger } from '@/lib/logger';
import { usePlayer } from '@/player';
import { radio } from '@/social/radioRuntime';
import { radioContextId, useRadio } from '@/social/radio';
import { toast } from '@/stores/toast';
import { useOqimAccess } from './access';
import { isOqimState, useOqim } from './core';
import { oqimT } from './i18n';
import { oqim } from './runtime';
import { createWave, waveSeedOf, type WaveAccess, type WaveTarget } from './wave';

export const wave = createWave({ oqim, radio });

/**
 * To'lqin huquqlari. `listener.oqim` o'chirilgan bo'lsa ham to'lqin ishlaydi — bepul dvigatelda va Premium
 * taklifisiz (kirish nuqtalari yo'qolmaydi).
 */
export function useWaveAccess(): WaveAccess & { loading: boolean; enabled: boolean } {
  const enabled = useFlag('listener.oqim');
  const a = useOqimAccess();
  return {
    enabled,
    authed: a.authed,
    loading: a.loading,
    canPlay: enabled && a.canPlay,
    canTune: enabled && a.canTune,
  };
}

/** Boshlash + xabarlar. Bepul dvigatelda xabarda "Premium bilan to'lqin sizni o'rganadi" (`/premium`). */
export async function startWaveWithToast(
  target: WaveTarget,
  access: WaveAccess & { enabled?: boolean },
  nav: { login(): void; premium(): void },
) {
  const seed = waveSeedOf(target);
  try {
    const { route, started } = await wave.start(target, access);
    if (route === 'login') return nav.login();
    if (!started) return toast({ message: oqimT('startError'), tone: 'error' });
    // Bepul dvigatel: tor ekranda ikki uzun matn sig'maydi — xabar taklifning o'zi, tugma "Premium olish"
    // (manba nomi "To'lqin: {nom}" pleyerda ko'rinadi).
    if (route === 'radio' && access.enabled !== false) {
      toast({
        message: oqimT('waveUpsell'),
        actionLabel: oqimT('getPremium'),
        onAction: nav.premium,
        durationMs: 6000,
      });
    } else {
      toast({ message: oqimT('fromTrackStarted', { title: seed.title }), tone: 'success' });
    }
  } catch (e) {
    logger.warn('wave start failed', e);
    if (isApiError(e) && e.code === 'PREMIUM_REQUIRED') nav.premium();
    else toast({ message: oqimT('startError'), tone: 'error' });
  }
}

/** Hozir ijro etilayotgan to'lqin (qaysi dvigatel bo'lmasin). */
export function useCurrentWave(): { engine: 'oqim' | 'radio'; seed: WaveSeed } | null {
  const oqimSeed = useOqim((s) => s.seed);
  const radioSeed = useRadio((s) => s.seed);
  const radioSid = useRadio((s) => s.sessionId);
  const inOqim = usePlayer((s) => isOqimState(s));
  const inRadio = usePlayer(
    (s) =>
      Boolean(radioSid) && s.playSource === 'radio' && s.contextId === radioContextId(radioSid!),
  );
  if (inOqim && oqimSeed) return { engine: 'oqim', seed: oqimSeed };
  if (inRadio && radioSeed) return { engine: 'radio', seed: radioSeed };
  return null;
}
