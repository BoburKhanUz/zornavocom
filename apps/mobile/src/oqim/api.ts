import {
  OQIM_ENDPOINTS as EP,
  dislikesPageSchema,
  oqimBatchSchema,
  oqimFeedbackResultSchema,
  oqimPreferencesSchema,
  type OqimFeedback,
  type OqimSettingsInput,
  type WaveSeedType,
} from '@zornavo/shared';
import { z } from 'zod';
import { client } from '@/api';

const activeSchema = z.object({ active: z.boolean() });

/** `POST /oqim/start` urug'i → kontrakt maydoni (`seedTrackId` | `seedArtistId` | `seedAlbumId`). */
export function oqimSeedBody(seed?: { type: WaveSeedType; id: string }): {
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

/** Shaxsiy cheksiz oqim (`/oqim/*`) va doimiy "yoqmadi" ro'yxati — web bilan bir xil kontrakt (`OQIM_ENDPOINTS`). */
export const oqimApi = {
  preferences: () =>
    client.get(EP.preferences, { auth: 'required', schema: oqimPreferencesSchema }),
  savePreferences: (settings: OqimSettingsInput) =>
    client.request('PUT', EP.preferences, {
      auth: 'required',
      body: settings,
      schema: oqimPreferencesSchema,
    }),
  start: (settings: OqimSettingsInput, seed?: { type: WaveSeedType; id: string }) =>
    client.post(
      EP.start,
      { settings, ...oqimSeedBody(seed) },
      { auth: 'required', schema: oqimBatchSchema },
    ),
  next: (sid: string) => client.get(EP.next(sid), { auth: 'required', schema: oqimBatchSchema }),
  feedback: (sid: string, body: OqimFeedback) =>
    client.post(EP.feedback(sid), body, { auth: 'required', schema: oqimFeedbackResultSchema }),
  dislikes: (cursor?: string | null) =>
    client.get(EP.dislikes(cursor), { auth: 'required', schema: dislikesPageSchema }),
  setDislike: (trackId: string, on: boolean) =>
    on
      ? client.request('PUT', EP.dislike(trackId), { auth: 'required', schema: activeSchema })
      : client.del(EP.dislike(trackId), { auth: 'required', schema: activeSchema }),
};
