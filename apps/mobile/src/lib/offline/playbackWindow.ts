/**
 * Offline ijro oynasi: shifrsiz vaqtinchalik nusxa faqat joriy va keyingi trek uchun mavjud bo'ladi.
 * Navbatdagi offline treklar `zornavo-offline:<trackId>` belgisi bilan turadi; oyna ichiga kirganda
 * `OfflineStore.openForPlayback` bilan ochiladi, oynadan chiqqanda darhol o'chiriladi va belgiga qaytariladi.
 * Sof mantiq (testlanadi): pleyer bilan bog'lash — `features/offlinePlayback.ts`.
 */
import type { OfflineStore } from './store';

export const OFFLINE_URL_PREFIX = 'zornavo-offline:';
export const offlinePlaceholder = (trackId: string) => `${OFFLINE_URL_PREFIX}${trackId}`;
export function placeholderTrackId(url: string): string | null {
  return url.startsWith(OFFLINE_URL_PREFIX) ? url.slice(OFFLINE_URL_PREFIX.length) : null;
}

export interface WindowItem {
  id: string;
  url: string;
}

/** Oyna indekslari: joriy + keyingi (`repeat: all` da oxiridan keyin boshiga). `ahead=0` — faqat joriy. */
export function windowIndices(
  length: number,
  index: number,
  repeat: 'off' | 'all' | 'one',
  ahead = 1,
): number[] {
  if (index < 0 || index >= length) return [];
  const out = [index];
  for (let k = 1; k <= ahead; k++) {
    let i = index + k;
    if (i >= length) {
      if (repeat !== 'all') break;
      i %= length;
    }
    if (!out.includes(i)) out.push(i);
  }
  return out;
}

type Store = Pick<
  OfflineStore,
  'openForPlayback' | 'releaseAllExcept' | 'releaseAll' | 'tempTrackOf'
>;

export function createOfflinePlaybackWindow(store: Store) {
  /** Element uchun ijro URI'si: belgi bo'lsa — shifrsiz nusxa ochiladi; aks holda null (o'zgartirish shart emas). */
  async function prepare(item: WindowItem): Promise<string | null> {
    const id = placeholderTrackId(item.url);
    return id ? store.openForPlayback(id) : null;
  }

  /**
   * Oynani yangilaydi: oynadan tashqaridagi nusxalar o'chiriladi va ularning URL'i belgiga qaytariladi,
   * oynadagi belgilar ochiladi. Qaytaradi: navbatga qo'llanadigan almashtirishlar.
   */
  async function sync(
    queue: readonly WindowItem[],
    index: number,
    repeat: 'off' | 'all' | 'one',
    opts: { ahead?: number } = {},
  ): Promise<{ index: number; url: string }[]> {
    const win = windowIndices(queue.length, index, repeat, opts.ahead ?? 1);
    const keep = new Set<string>();
    for (const i of win) {
      const it = queue[i]!;
      const id = placeholderTrackId(it.url) ?? store.tempTrackOf(it.url);
      if (id) keep.add(id);
    }
    const replacements: { index: number; url: string }[] = [];
    // Avval oynadan tashqaridagilarni belgiga qaytarish (o'chiriladigan faylga havola qolmasin).
    queue.forEach((it, i) => {
      if (win.includes(i)) return;
      const id = store.tempTrackOf(it.url);
      if (id && !keep.has(id)) replacements.push({ index: i, url: offlinePlaceholder(id) });
    });
    store.releaseAllExcept(keep);
    for (const i of win) {
      const it = queue[i]!;
      if (!placeholderTrackId(it.url)) continue;
      try {
        replacements.push({ index: i, url: (await prepare(it))! });
      } catch {
        // Litsenziya tugagan / fayl buzilgan — element belgi bo'lib qoladi, pleyer xatoni ko'rsatadi.
      }
    }
    return replacements;
  }

  return { prepare, sync, releaseAll: () => store.releaseAll() };
}

export type OfflinePlaybackWindow = ReturnType<typeof createOfflinePlaybackWindow>;
