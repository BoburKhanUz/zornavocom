/**
 * Kliplar va ringtonlar uchun sof yordamchilar (UI'siz, unit testlanadi).
 */
import type { RingtoneFormat } from '@zornavo/shared';

export type MobileOs = 'ios' | 'android' | 'other';

/** User-Agent bo'yicha mobil OT (iPadOS 13+ "Macintosh" + teginish bilan o'zini Mac deb ko'rsatadi). */
export function detectMobileOs(ua: string, maxTouchPoints = 0): MobileOs {
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && maxTouchPoints > 1)) return 'ios';
  return 'other';
}

/** iPhone — M4R (GarageBand/Finder orqali rington), Android va boshqalar — MP3. */
export const recommendedRingtoneFormat = (os: MobileOs): RingtoneFormat =>
  os === 'ios' ? 'm4r' : 'mp3';

/**
 * Ko'rilgan vaqtni hisoblash (`timeupdate` oraliqlari yig'indisi): oldinga sakrash (seek) ko'rilgan hisoblanmaydi.
 * `thresholdSec` ga yetganda bir marta `onReach` chaqiriladi (server ham qayta tekshiradi: min_play_seconds, soatiga 1).
 */
export function createViewTracker(thresholdSec: number, onReach: (watchedSec: number) => void) {
  let watched = 0;
  let last: number | null = null;
  let fired = false;
  return {
    /** `currentTime` (soniya) — har `timeupdate` da. */
    tick(currentTime: number) {
      if (last !== null) {
        const d = currentTime - last;
        if (d > 0 && d < 2) watched += d;
      }
      last = currentTime;
      if (!fired && watched >= thresholdSec) {
        fired = true;
        onReach(Math.floor(watched));
      }
    },
    /** Pauza/seek: keyingi tick oraliq sifatida hisoblanmasin. */
    reset() {
      last = null;
    },
    get watchedSec() {
      return watched;
    },
    get reported() {
      return fired;
    },
  };
}

/** Ko'rish chegarasi: 30 s yoki qisqa videoda yarmi (API bilan bir xil qoida; aniq qiymat serverda). */
export const viewThresholdSec = (durationSec: number | null, minPlaySec = 30): number =>
  durationSec ? Math.max(1, Math.min(minPlaySec, Math.floor(durationSec / 2))) : minPlaySec;

/** Fayl nomini xavfsiz qilish (yuklab olish atributi uchun). */
export const safeFileName = (name: string): string =>
  name
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'ringtone';
