/**
 * Mobil audio effektlari: 5 polosali ekvalayzer (web bilan bir xil presetlar, `@zornavo/shared`) va crossfade.
 *
 * Imkoniyatlar platformaga qarab (feature detection):
 *  - EQ: Android + native `ZornavoAudioFx` + RNTP ExoPlayer audio sessiyasi topildi + qurilma `Equalizer` ni
 *    qo'llab-quvvatlaydi. iOS: mavjud emas (RNTP AVPlayer → AVAudioEngine zanjiri yo'q) — sozlamada izoh bilan.
 *  - Crossfade: native dvigatelda (iOS + Android) — bitta pleyer bilan: trek oxirida ovozni pasaytirish va keyingi
 *    trek boshida ko'tarish (RNTP bitta pleyer; ikki pleyerli haqiqiy ustma-ust o'tish imkonsiz). Web preview — yo'q.
 */
import { EQ_BANDS_HZ, EQ_PRESET_GAINS, type EqPresetId } from '@zornavo/shared';
import type { NativeAudioFxModule } from '../../modules/zornavo-audio-fx';

export type EqUnavailableReason = 'platform' | 'no_module' | 'no_session' | 'unsupported';

export interface AudioFxCapabilities {
  eq: boolean;
  eqReason?: EqUnavailableReason;
  crossfade: boolean;
}

/** Preset (dB) → qurilma polosalari (millibel). Kotlin `EqMapping.levelsMb` bilan bir xil algoritm. */
export function levelsForDevice(
  preset: EqPresetId,
  centersHz: readonly number[],
  minMb: number,
  maxMb: number,
): number[] {
  const hz = EQ_BANDS_HZ;
  const db = EQ_PRESET_GAINS[preset];
  return centersHz.map((c) => {
    const f = Math.max(1, c);
    let v: number;
    if (f <= hz[0]) v = db[0];
    else if (f >= hz[hz.length - 1]!) v = db[db.length - 1]!;
    else {
      let k = 0;
      while (hz[k + 1]! < f) k++;
      const t = (Math.log(f) - Math.log(hz[k]!)) / (Math.log(hz[k + 1]!) - Math.log(hz[k]!));
      v = db[k]! + t * (db[k + 1]! - db[k]!);
    }
    return Math.min(maxMb, Math.max(minMb, Math.round(v * 100)));
  });
}

export interface AudioFxDeps {
  platform: string;
  native: NativeAudioFxModule | null;
  /** Native pleyer dvigateli (RNTP) — crossfade uchun. */
  nativeEngine: boolean;
}

/**
 * EQ boshqaruvchisi: sessiya ID'si har ijro boshlanishida / trek almashganda qayta tekshiriladi (pleyer qayta
 * yaratilsa sessiya o'zgaradi), preset faqat o'zgarganda qo'llanadi.
 */
export function createAudioFx(deps: AudioFxDeps) {
  let session = 0;
  let applied: { session: number; preset: EqPresetId } | null = null;
  let unsupported = false;
  let wanted: EqPresetId = 'flat';

  const capabilities = (): AudioFxCapabilities => {
    const crossfade = deps.nativeEngine;
    if (deps.platform === 'ios') return { eq: false, eqReason: 'platform', crossfade };
    if (deps.platform !== 'android' || !deps.native)
      return { eq: false, eqReason: 'no_module', crossfade };
    if (unsupported) return { eq: false, eqReason: 'unsupported', crossfade };
    return session > 0 ? { eq: true, crossfade } : { eq: false, eqReason: 'no_session', crossfade };
  };

  /** Sessiyani yangilaydi va kerak bo'lsa presetni qo'llaydi. Qaytaradi: joriy imkoniyatlar. */
  const sync = (): AudioFxCapabilities => {
    const native = deps.native;
    if (deps.platform !== 'android' || !native) return capabilities();
    try {
      session = native.getPlayerAudioSessionId() || 0;
    } catch {
      session = 0;
    }
    if (session <= 0 || unsupported) return capabilities();
    if (applied && applied.session === session && applied.preset === wanted) return capabilities();
    try {
      if (wanted === 'flat') {
        native.setEqualizer(session, false, []);
      } else {
        const info = native.getEqualizerInfo(session);
        native.setEqualizer(
          session,
          true,
          levelsForDevice(wanted, info.centersHz, info.minLevelMb, info.maxLevelMb),
        );
      }
      applied = { session, preset: wanted };
    } catch (e) {
      if ((e as { code?: string })?.code === 'ERR_EQ_UNSUPPORTED') unsupported = true;
    }
    return capabilities();
  };

  return {
    capabilities,
    sync,
    setPreset(preset: EqPresetId) {
      wanted = preset;
      return sync();
    },
  };
}

export type AudioFx = ReturnType<typeof createAudioFx>;
