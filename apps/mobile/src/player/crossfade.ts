/**
 * Crossfade (bitta pleyer bilan): trek oxirgi `sec` soniyasida ovoz pasayadi, avtomatik o'tishdan keyin yangi trek
 * boshida shuncha vaqt ichida ko'tariladi. Teng quvvatli egri (web `crossfadeGains` bilan bir xil shakl).
 * Sof funksiyalar — testlanadi; dvigatel (`engine.native.ts`) `setVolume` bilan qo'llaydi.
 */

const curve = (x: number) => Math.sin((Math.max(0, Math.min(1, x)) * Math.PI) / 2);

export interface FadeInput {
  crossfadeSec: number;
  position: number;
  duration: number;
  /** Joriy trek avtomatik o'tish bilan boshlanganidan beri (s); qo'lda o'tishda — null (fade-in yo'q). */
  sinceAutoStart: number | null;
}

/** 0..1 ko'paytuvchi. Juda qisqa treklarda (davomiylik < 2×sec) fade qo'llanmaydi. */
export function fadeMultiplier({
  crossfadeSec: sec,
  position,
  duration,
  sinceAutoStart,
}: FadeInput): number {
  if (!(sec > 0) || !(duration > sec * 2)) return 1;
  const out = curve((duration - position) / sec);
  const inn = sinceAutoStart === null ? 1 : curve(sinceAutoStart / sec);
  return Math.min(out, inn);
}

/** Fade oynasidami (taymer faqat shunda ishlaydi). */
export function inFadeWindow(i: FadeInput): boolean {
  if (!(i.crossfadeSec > 0) || !(i.duration > i.crossfadeSec * 2)) return false;
  return (
    i.duration - i.position <= i.crossfadeSec + 0.25 ||
    (i.sinceAutoStart !== null && i.sinceAutoStart < i.crossfadeSec)
  );
}

/** Trek almashuvi avtomatikmi: oldingi trek oxiriga yaqin edi (progress hodisalari ~1 s oraliqda). */
export function wasAutoAdvance(
  lastPosition: number,
  lastDuration: number,
  crossfadeSec: number,
): boolean {
  return lastDuration > 0 && lastDuration - lastPosition <= Math.max(crossfadeSec, 0) + 1.5;
}
