/** "18+ kontentni yashirish" yoqilgan bo'lsa explicit treklarni olib tashlaydi. */
export function filterExplicit<T extends { explicit: boolean }>(
  items: readonly T[],
  hide: boolean,
): T[] {
  return hide ? items.filter((t) => !t.explicit) : [...items];
}
