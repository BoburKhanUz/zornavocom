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

/**
 * Avtomatik davom ettirish: navbat (albom, pleylist, artist, bitta trek) tugashidan oldin oxiriga to'lqin treklari
 * qo'shiladi. Kontekst (manba nomi, statistika manbasi) darhol emas, shu treklarning birinchisi boshlanganda almashadi —
 * oxirgi albom qo'shig'i hali "Albom" bo'lib turadi va statistikada ham albomga yoziladi.
 */
export interface QueueHandover<C extends object> {
  /** Qo'shilgan navbat elementlari kalitlari. */
  keys: readonly string[];
  /** Shu elementlardan biri boshlanganda qo'llanadigan kontekst. */
  context: C;
}

/**
 * Pleyer holati o'zgarishiga (`patch`) kutilayotgan almashuvni qo'shadi — bitta `set` ichida, shuning uchun kuzatuvchilar
 * (tinglash hodisalari) yangi trekni eski manba bilan ko'rmaydi. Navbat almashtirilgan bo'lsa kutilayotgan almashuv bekor.
 */
export function withHandover<
  C extends object,
  S extends { queue: readonly { key: string }[]; index: number; handover: QueueHandover<C> | null },
>(state: S, patch: Partial<S>): Partial<S> {
  const h = patch.handover === undefined ? state.handover : patch.handover;
  if (!h || (!patch.queue && patch.index === undefined && patch.handover === undefined))
    return patch;
  const queue = patch.queue ?? state.queue;
  const key = queue[patch.index ?? state.index]?.key;
  if (key !== undefined && h.keys.includes(key)) return { ...patch, ...h.context, handover: null };
  return queue.some((q) => h.keys.includes(q.key)) ? patch : { ...patch, handover: null };
}

/** Oxirgi trek boshlanganidan shuncha soniya o'tgach davomi so'raladi (treklarni tez varaqlashda behuda so'rov ketmaydi). */
export const AUTOPLAY_AFTER_SEC = 3;

export interface AutoplayState {
  queue: readonly { key: string }[];
  index: number;
  position: number;
  playing: boolean;
  repeat: string;
  sleepAtTrackEnd: boolean;
  /** Statistika manbasi (`oqim`/`radio` — to'lqinning o'zi tugamaydi). */
  playSource: string | null;
  handover: object | null;
}

/** Navbat tugayaptimi va davomini hozir so'rash kerakmi. */
export function autoplayDue(s: AutoplayState): boolean {
  return (
    s.index >= 0 &&
    s.index === s.queue.length - 1 &&
    s.playing &&
    s.position >= AUTOPLAY_AFTER_SEC &&
    s.repeat === 'off' &&
    !s.sleepAtTrackEnd &&
    s.playSource !== 'oqim' &&
    s.playSource !== 'radio' &&
    !s.handover
  );
}

/** Davomi nimaga o'xshash bo'ladi: albom/artist ijrosida — shu albom/artist, qolganida — oxirgi trek. */
export function autoplaySeed(
  playSource: string | null,
  contextId: string | null,
  trackId: string,
): { type: 'album' | 'artist' | 'track'; id: string } {
  if (contextId && (playSource === 'album' || playSource === 'artist'))
    return { type: playSource, id: contextId };
  return { type: 'track', id: trackId };
}

/** Davomi uchun treklar: hozirgina eshitilganlar chiqariladi; kichik katalogda yangisi bo'lmasa — faqat joriysi. */
export function autoplayTracks<T extends { id: string }>(
  batch: readonly T[],
  heardIds: readonly string[],
  currentId: string,
): T[] {
  const fresh = waveAppend(batch, [...heardIds, currentId]);
  return fresh.length ? fresh : waveAppend(batch, [currentId]);
}
