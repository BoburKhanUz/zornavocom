import {
  OQIM_ENDPOINTS as EP,
  dislikesPageSchema,
  oqimBatchSchema,
  oqimFeedbackResultSchema,
  oqimPreferencesSchema,
  type DislikesPage,
  type OqimBatch,
  type OqimFeedback,
  type OqimFeedbackResult,
  type OqimPreferences,
  type OqimSettingsInput,
  type WaveSeedType,
} from '@zornavo/shared';
import { z } from 'zod';
import type { HttpRequest } from './social';

const activeSchema = z.object({ active: z.boolean() });

/** `POST /oqim/start` urug'i (to'lqin): trek, artist yoki albom. */
export type OqimStartSeed = { type: WaveSeedType; id: string };
export function oqimSeedBody(seed?: OqimStartSeed): {
  seedTrackId?: string;
  seedArtistId?: string;
  seedAlbumId?: string;
} {
  if (!seed) return {};
  return seed.type === 'track'
    ? { seedTrackId: seed.id }
    : seed.type === 'artist'
      ? { seedArtistId: seed.id }
      : { seedAlbumId: seed.id };
}

/** Shaxsiy cheksiz oqim (`/oqim/*`) va doimiy "yoqmadi" ro'yxati (`/me/dislikes`). */
export interface OqimApi {
  preferences(): Promise<OqimPreferences>;
  savePreferences(settings: OqimSettingsInput): Promise<OqimPreferences>;
  /** Urug' — "To'lqin" (trek/artist/albom); ko'pi bilan bittasi. */
  start(settings: OqimSettingsInput, seed?: OqimStartSeed): Promise<OqimBatch>;
  next(sessionId: string): Promise<OqimBatch>;
  feedback(sessionId: string, input: OqimFeedback): Promise<OqimFeedbackResult>;
  dislikes(cursor?: string | null): Promise<DislikesPage>;
  setDislike(trackId: string, on: boolean): Promise<{ active: boolean }>;
}

export function createHttpOqimApi(request: HttpRequest): OqimApi {
  return {
    preferences: () => request(EP.preferences, { schema: oqimPreferencesSchema }),
    savePreferences: (settings) =>
      request(EP.preferences, { method: 'PUT', body: settings, schema: oqimPreferencesSchema }),
    start: (settings, seed) =>
      request(EP.start, {
        method: 'POST',
        body: { settings, ...oqimSeedBody(seed) },
        schema: oqimBatchSchema,
      }),
    next: (sid) => request(EP.next(sid), { schema: oqimBatchSchema }),
    feedback: (sid, input) =>
      request(EP.feedback(sid), { method: 'POST', body: input, schema: oqimFeedbackResultSchema }),
    dislikes: (cursor) => request(EP.dislikes(cursor), { schema: dislikesPageSchema }),
    setDislike: (trackId, on) =>
      request(EP.dislike(trackId), { method: on ? 'PUT' : 'DELETE', schema: activeSchema }),
  };
}
