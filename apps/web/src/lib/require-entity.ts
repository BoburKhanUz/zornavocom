import type { Locale } from '@zornavo/shared';
import { getLocale } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { isGuestRequest } from './metadata';
import { loadEntity, loadList, type EntityKind, type ListKind } from './ssr/loaders';

const skip = async () =>
  (await headers()).get('sec-fetch-dest') === 'empty' || !(await isGuestRequest());

/**
 * Yo'q trek/albom/artist uchun haqiqiy HTTP 404. `loading.tsx` dan YUQORIDAGI layout'da chaqiriladi: javob oqimi
 * boshlanib, 200 yuborilgach statusni o'zgartirib bo'lmaydi. Ilova ichidagi o'tishda (`fetch`, `Sec-Fetch-Dest: empty`)
 * kutilmaydi — skelet darhol chiqadi, "sahifa yo'q" ko'rinishini sahifaning o'zi beradi. Robotlar bu sarlavhani
 * yubormaydi, ular doim tekshiriladi. API javob bermasa sahifa ochilaveradi (nosozlik 404 emas).
 */
export async function requireEntity(kind: EntityKind, id: string): Promise<void> {
  if (await skip()) return;
  const r = await loadEntity(kind, id, (await getLocale()) as Locale);
  if (r.status === 'not_found') notFound();
}

/** Ro'yxat sahifasi ma'lumotini skeletdan oldin tayyorlaydi: birinchi ochilishda kontent darhol, skeletsiz chiqadi. */
export async function preloadList(kind: ListKind): Promise<void> {
  if (await skip()) return;
  await loadList(kind, (await getLocale()) as Locale);
}
