import {
  CLIENT_ENDPOINTS as EP,
  artistSummarySchema,
  clearHistoryResultSchema,
  clientAppVersionGateSchema,
  clientChartSchema,
  clientFlagsSchema,
  clientGenreDetailSchema,
  clientHistoryItemSchema,
  clientListOf,
  clientMoodDetailSchema,
  clientMoodSchema,
  clientPlayIngestResultSchema,
  clientPublicSettingsSchema,
  clientStreamInfoSchema,
  playerEntitlementsSchema,
  type ClientChartPeriod,
  type ClientQueuedPlay,
} from '@zornavo/shared';
import { z } from 'zod';
import { client } from './index';

/** Tarix sahifasi (keyset): `{ items, nextCursor }`. */
const historyPageSchema = z.object({ items: z.array(clientHistoryItemSchema), nextCursor: z.string().nullable().default(null) });

export interface FlagsQuery {
  platform?: 'ios' | 'android' | 'web';
  appVersion?: string;
  locale?: string;
  deviceId?: string;
}

const qs = (o: Record<string, string | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : '';
};

/**
 * Tinglovchi API'ning mobil ilovada avval ishlatilmagan qismi: tinglash hodisalari, server tarixi, chartlar,
 * janr/kayfiyat sahifalari, bayroqlar, ochiq sozlamalar, ilova versiyasi va skip limiti.
 */
export const listenerApi = {
  /** `?skip=1` — foydalanuvchi oldingi trekni o'tkazib yubordi: server bepul tarif limitini hisoblaydi (429 `SKIP_LIMIT_REACHED`). */
  stream: (trackId: string, opts: { skip?: boolean } = {}) =>
    client.get(`${EP.stream(trackId)}${opts.skip ? '?skip=1' : ''}`, { auth: 'required', schema: clientStreamInfoSchema }),
  entitlements: () => client.get('/player/entitlements', { auth: 'required', schema: playerEntitlementsSchema }),
  /** Offline navbatdagi tinglashlar paketi (≤ 200), `clientEventId` bilan idempotent. */
  recordPlays: (events: ClientQueuedPlay[]) => client.post(EP.plays, { events }, { auth: 'required', schema: clientPlayIngestResultSchema }),
  history: (cursor?: string | null) =>
    client.get(`${EP.history}${qs({ cursor: cursor ?? undefined, limit: '50' })}`, { auth: 'required', schema: historyPageSchema }),
  clearHistory: () => client.del(EP.history, { auth: 'required', schema: clearHistoryResultSchema }),
  followedArtists: () => client.get(EP.followedArtists, { auth: 'required', schema: clientListOf(artistSummarySchema) }),
  chart: (period: ClientChartPeriod) => client.get(EP.chart(period), { schema: clientChartSchema }),
  genre: (id: string) => client.get(EP.genre(id), { schema: clientGenreDetailSchema }),
  moods: () => client.get('/moods', { schema: clientListOf(clientMoodSchema) }),
  mood: (id: string) => client.get(`/moods/${encodeURIComponent(id)}`, { schema: clientMoodDetailSchema }),
  flags: (q: FlagsQuery) => client.get(`/flags${qs({ ...q })}`, { auth: 'optional', schema: clientFlagsSchema }),
  publicSettings: () => client.get('/settings/public', { auth: 'none', schema: clientPublicSettingsSchema }),
  appVersion: (platform: 'ios' | 'android', version: string) =>
    client.get(`/app-version${qs({ platform, version })}`, { auth: 'none', schema: clientAppVersionGateSchema }),
};
