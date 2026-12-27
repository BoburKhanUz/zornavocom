/**
 * Kliplar va ringtonlar uchun sof yordamchilar (UI'siz, unit testlanadi).
 */
import type { RingtoneFormat } from '@zornavo/shared';

/** iOS — M4R (GarageBand / Finder orqali rington), Android va boshqalar — MP3. */
export const recommendedRingtoneFormat = (os: string): RingtoneFormat =>
  os === 'ios' ? 'm4r' : 'mp3';

/** Ulashish oynasi uchun MIME va iOS UTI (M4R — `com.apple.m4a-audio` oilasi). */
export function ringtoneShareType(format: RingtoneFormat): { mimeType: string; UTI: string } {
  if (format === 'm4r') return { mimeType: 'audio/mp4', UTI: 'com.apple.m4a-audio' };
  if (format === 'ogg') return { mimeType: 'audio/ogg', UTI: 'org.xiph.ogg-audio' };
  return { mimeType: 'audio/mpeg', UTI: 'public.mp3' };
}

/** Fayl nomini qurilma fayl tizimi uchun xavfsiz qilish. */
export const safeFileName = (name: string): string =>
  name
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'ringtone';

/** Ko'rish chegarasi: 30 s yoki qisqa videoda yarmi (API bilan bir xil qoida; aniq tekshiruv serverda). */
export const viewThresholdSec = (durationSec: number | null, minPlaySec = 30): number =>
  durationSec ? Math.max(1, Math.min(minPlaySec, Math.floor(durationSec / 2))) : minPlaySec;

/**
 * Ko'rilgan vaqtni yig'ish (har `timeUpdate` da `currentTime`): oldinga sakrash hisoblanmaydi;
 * chegaraga yetganda bir marta `onReach` chaqiriladi.
 */
export function createViewTracker(thresholdSec: number, onReach: (watchedSec: number) => void) {
  let watched = 0;
  let last: number | null = null;
  let fired = false;
  return {
    tick(currentTime: number) {
      if (last !== null) {
        const d = currentTime - last;
        if (d > 0 && d < 3) watched += d;
      }
      last = currentTime;
      if (!fired && watched >= thresholdSec) {
        fired = true;
        onReach(Math.floor(watched));
      }
    },
    reset() {
      last = null;
    },
    get watchedSec() {
      return watched;
    },
  };
}

/** YouTube WebView ichida faqat embed domenida qolish (tashqi havolalar tizim brauzerida ochiladi). */
export const isAllowedEmbedUrl = (url: string): boolean =>
  /^https:\/\/(www\.)?youtube-nocookie\.com\/embed\//.test(url) || url === 'about:blank';
