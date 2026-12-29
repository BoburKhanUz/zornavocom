/** Muqova karuseli hisob-kitoblari — sof funksiyalar (komponentsiz testlanadi). */

/** Qo'shni treklarning navbatdagi o'rni; yo'q bo'lsa `null`. "Hammasini takrorlash"da navbat aylanadi. */
export function coverSlots(length: number, index: number, loop: boolean) {
  if (index < 0 || length === 0) return { prev: null, next: null };
  return {
    prev: index > 0 ? index - 1 : loop ? length - 1 : null,
    next: index < length - 1 ? index + 1 : loop ? 0 : null,
  };
}

/**
 * Barmoq qo'yib yuborilganda: 1 — keyingi, -1 — oldingi, 0 — joyiga qaytadi. Muqovaning beshdan biri surilgan yoki tez
 * siltangan bo'lishi kerak; siltash yo'nalishi surilgan tomonga teskari bo'lsa (fikridan qaytdi) — o'tilmaydi.
 */
export function swipeTarget(
  dx: number,
  vx: number,
  size: number,
  hasPrev: boolean,
  hasNext: boolean,
): 1 | -1 | 0 {
  'worklet';
  const flick = Math.abs(vx) > 400;
  if (flick && Math.sign(vx) !== Math.sign(dx)) return 0;
  if (!flick && Math.abs(dx) < size * 0.2) return 0;
  if (dx < 0) return hasNext ? 1 : 0;
  return dx > 0 && hasPrev ? -1 : 0;
}
