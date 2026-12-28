/**
 * "To'lqin" navbatini to'ldirish qoidalari — web va mobil, oqim va radio dvigatellari uchun bitta joyda.
 * To'lqin tugamaydi: katalog kichik bo'lsa ham qo'shiqlar qaytadan aylanadi.
 */

/** Natijasiz so'rovdan keyin shu trek ustida qayta so'rashgacha kutish (pleyer holati soniyasiga bir necha marta o'zgaradi). */
export const WAVE_RETRY_MS = 15_000;

/** Navbatda turgan qo'shiqlar takrorlanmaydi; lekin oldinda hech narsa qolmagan bo'lsa takror qo'shiladi — ijro to'xtamaydi. */
export function waveAppend<T extends { id: string }>(
  batch: readonly T[],
  /** Joriy trek va undan keyingilar. */
  queuedIds: readonly string[],
): T[] {
  const queued = new Set(queuedIds);
  const fresh = batch.filter((t) => !queued.has(t.id));
  return fresh.length || queuedIds.length > 1 ? fresh : [...batch];
}

/** Sessiya qayta tiklanmaydi (muddati tugagan yoki huquq yo'q). Tarmoq uzilishi va 5xx/429 — vaqtinchalik. */
export function isWaveSessionGone(e: unknown): boolean {
  const status = (e as { statusCode?: unknown } | null)?.statusCode;
  return status === 401 || status === 403 || status === 404;
}

/** Bo'sh javob yoki xatodan keyin shu o'rinda qayta-qayta so'ramaydi; keyingi trekka o'tilsa — darhol so'raydi. */
export function createWaveGate(now: () => number = Date.now) {
  let blocked: { at: string; until: number } | null = null;
  return {
    ready: (at: string) => blocked?.at !== at || now() >= blocked.until,
    miss: (at: string) => {
      blocked = { at, until: now() + WAVE_RETRY_MS };
    },
  };
}
