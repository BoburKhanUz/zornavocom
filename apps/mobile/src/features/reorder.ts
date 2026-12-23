/** Drag & drop tartiblash hisob-kitoblari (UI'dan alohida — test qilinadi, worklet ichida ham ishlaydi). */
export const REORDER_ROW_HEIGHT = 64;

/** Surilgan masofadan yangi o'rin (worklet ichida ham ishlatiladi). */
export function targetIndex(
  from: number,
  dy: number,
  count: number,
  rowHeight = REORDER_ROW_HEIGHT,
): number {
  'worklet';
  return Math.max(0, Math.min(count - 1, Math.round(from + dy / rowHeight)));
}

/** Boshqa qatorlar qanchaga siljiydi (ko'tarilgan qator `active` dan `hover` ga o'tganda). */
export function rowShift(
  index: number,
  active: number,
  hover: number,
  rowHeight = REORDER_ROW_HEIGHT,
): number {
  'worklet';
  if (active < 0 || index === active) return 0;
  if (active < index && hover >= index) return -rowHeight;
  if (active > index && hover <= index) return rowHeight;
  return 0;
}
