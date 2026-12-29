import type { Locale } from '@zornavo/shared';
import type { ZornavoApi } from '@/lib/api/types';
import { qk } from '@/lib/query-keys';
import { sk } from '@/lib/social-keys';
import { serverApi } from './server-api';
import { ssrLoad, type SsrResult } from './ssr-cache';

/** Har sahifa turi: ma'lumotni olish va klient ko'rinishi (`useQuery`) ishlatadigan kalit. */
const ENTITIES = {
  track: { key: qk.track, load: (a: ZornavoApi, id: string) => a.track(id) },
  album: { key: qk.album, load: (a: ZornavoApi, id: string) => a.album(id) },
  artist: { key: qk.artist, load: (a: ZornavoApi, id: string) => a.artist(id) },
  playlist: { key: qk.playlist, load: (a: ZornavoApi, id: string) => a.playlist(id) },
  genre: { key: qk.genre, load: (a: ZornavoApi, id: string) => a.genre(id) },
  mood: { key: sk.mood, load: (a: ZornavoApi, id: string) => a.social.mood(id) },
  video: {
    key: (id: string) => ['video', id] as const,
    load: (a: ZornavoApi, id: string) => a.videos.get(id),
  },
} as const;

export type EntityKind = keyof typeof ENTITIES;
export type EntityData<K extends EntityKind> = Awaited<ReturnType<(typeof ENTITIES)[K]['load']>>;

export const entityQueryKey = (kind: EntityKind, id: string) => ENTITIES[kind].key(id);

export function loadEntity<K extends EntityKind>(
  kind: K,
  id: string,
  locale: Locale,
): Promise<SsrResult<EntityData<K>>> {
  const load = ENTITIES[kind].load as (a: ZornavoApi, id: string) => Promise<EntityData<K>>;
  return ssrLoad(`${kind}:${id}:${locale}`, () => load(serverApi(locale), id));
}

/** Ro'yxat sahifalari (bosh sahifa, chart, janrlar). */
const LISTS = {
  home: { key: qk.home, load: (a: ZornavoApi) => a.home() },
  charts: { key: qk.chart('daily'), load: (a: ZornavoApi) => a.chart('daily') },
  genres: { key: qk.genres, load: (a: ZornavoApi) => a.genres() },
} as const;
export type ListKind = keyof typeof LISTS;

export async function loadList(kind: ListKind, locale: Locale) {
  const { key, load } = LISTS[kind];
  const result = await ssrLoad<unknown>(`list:${kind}:${locale}`, () => load(serverApi(locale)));
  return { key, result };
}
