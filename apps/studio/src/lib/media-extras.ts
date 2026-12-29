/**
 * Kliplar va ringtonlar sahifalari uchun sof yordamchilar (UI'siz, unit testlanadi).
 */
import {
  RINGTONE_MAX_MS,
  RINGTONE_MIN_MS,
  type MediaProcessingState,
  type StudioVideo,
} from '@zornavo/shared';

export { parseYoutubeId } from '@zornavo/shared';

/** Faqat qoralama va rad etilgan kontent tahrirlanadi / qayta yuboriladi (API qoidasi bilan bir xil). */
export const isEditableStatus = (status: string): boolean =>
  status === 'draft' || status === 'rejected';

/** Yuklangan klip faylini almashtirish: ko'rib chiqilayotgan/yashirilgan klipda va moderatsiyadagi yangi fayl ustidan — yo'q. */
export const canReplaceFile = (
  v: Pick<StudioVideo, 'source' | 'status' | 'replacement'>,
): boolean =>
  v.source === 'upload' &&
  ['draft', 'rejected', 'scheduled', 'published'].includes(v.status) &&
  v.replacement?.state !== 'in_review';

/** Moderatsiyaga yuborish mumkinmi: tahrirlanadigan holat va fayl ishlov xatosi yo'q (ringtonda — fayllar tayyor). */
export function canSubmit(
  item: {
    status: string;
    processing: MediaProcessingState;
    replacement?: StudioVideo['replacement'];
  },
  kind: 'video' | 'ringtone',
): boolean {
  if (!isEditableStatus(item.status)) return false;
  if (item.replacement?.state === 'processing') return false;
  if (item.processing === 'failed') return false;
  return kind === 'video' ? true : item.processing === 'ready';
}

/** 75_500 → "1:15" (daqiqa:soniya). */
export function formatMs(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** "1:15" yoki "75" → 75_000 ms; noto'g'ri qiymat — null. */
export function parseTime(v: string): number | null {
  const s = v.trim();
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(s);
  if (m) return (Number(m[1]) * 60 + Number(m[2])) * 1000;
  if (/^\d{1,4}$/.test(s)) return Number(s) * 1000;
  return null;
}

/**
 * Rington kesmasini trek chegarasiga moslash: davomiylik 5–30 s, boshlanish + davomiylik ≤ trek uzunligi.
 * Trek 5 s dan qisqa bo'lsa — butun trek.
 */
export function clampRingtoneRange(
  startMs: number,
  durationMs: number,
  trackMs: number,
): { startMs: number; durationMs: number } {
  const maxDur = Math.min(RINGTONE_MAX_MS, trackMs);
  const dur = Math.round(
    Math.min(maxDur, Math.max(Math.min(RINGTONE_MIN_MS, trackMs), durationMs)),
  );
  const start = Math.round(Math.min(Math.max(0, startMs), Math.max(0, trackMs - dur)));
  return { startMs: start, durationMs: dur };
}

/** Trekdagi tavsiya etilgan boshlanish (API `previewStartMs`, bo'lmasa — 0) bilan standart kesma. */
export function defaultRingtoneRange(
  trackMs: number,
  previewStartMs: number | null,
): { startMs: number; durationMs: number } {
  return clampRingtoneRange(previewStartMs ?? 0, RINGTONE_MAX_MS, trackMs);
}
