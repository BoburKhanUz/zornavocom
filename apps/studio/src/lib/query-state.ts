/**
 * Ro'yxat "o'rnashmagan": birinchi yuklash yoki sahifa ochilgandagi qayta yuklash hali tugamagan.
 * Bu vaqtda keshdagi eskirgan ro'yxat o'rniga skeleton ko'rsatiladi — aks holda yangi ma'lumot kelganda
 * qatorlar qayta saralanib kursor ostida siljiydi.
 */
export function isListSettling(q: {
  isLoading: boolean;
  isFetching: boolean;
  isFetchedAfterMount: boolean;
}): boolean {
  return q.isLoading || (q.isFetching && !q.isFetchedAfterMount);
}
