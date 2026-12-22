import {
  authTokensSchema,
  userMeSchema,
  trackSummarySchema,
  paginated,
  type EmailLogin,
  type TelegramLogin,
  type UserMe,
} from '@zornavo/shared';
import { z } from 'zod';
import { createSecureTokenStore } from '@/auth/tokenStore';
import { assertSecureBaseUrl, env } from '@/lib/env';
import { createApiClient, createFetchTransport, type ApiClient, type SessionEndReason } from './client';
import { createMockServer } from './mock/server';
import {
  albumDetailSchema,
  artistDetailSchema,
  genreSchema,
  homeSchema,
  playlistSchema,
  searchResultSchema,
  streamSchema,
  trackDetailSchema,
} from './types';

export const loginResponseSchema = authTokensSchema.extend({ isNewUser: z.boolean().optional() });
export type LoginResponse = z.infer<typeof loginResponseSchema>;
export const otpRequestResponseSchema = z.object({
  resendAfterSec: z.number().int().positive().default(60),
  ttlSec: z.number().int().positive().default(300),
});

type SessionListener = (reason: SessionEndReason) => void;
const sessionListeners = new Set<SessionListener>();
export const onSessionEnd = (l: SessionListener) => {
  sessionListeners.add(l);
  return () => sessionListeners.delete(l);
};

function createDefaultClient(): ApiClient {
  if (!env.useMocks) assertSecureBaseUrl(env.apiUrl, env.isDev);
  const transport = env.useMocks ? createMockServer({ latencyMs: 450 }).transport : createFetchTransport(env.apiUrl);
  return createApiClient({
    transport,
    tokenStore: createSecureTokenStore(),
    onSessionEnd: (reason) => sessionListeners.forEach((l) => l(reason)),
  });
}

export const client = createDefaultClient();

const enc = encodeURIComponent;

/** Tipli endpoint funksiyalari. Har bir javob Zod sxema bilan tekshiriladi. */
export const api = {
  auth: {
    requestPhoneOtp: (phone: string, captchaToken?: string) =>
      client.post('/auth/phone/request', { phone }, {
        auth: 'none',
        schema: otpRequestResponseSchema,
        headers: captchaToken ? { 'X-Captcha-Token': captchaToken } : undefined,
      }),
    verifyPhoneOtp: (phone: string, code: string) =>
      client.post('/auth/phone/verify', { phone, code }, { auth: 'none', schema: loginResponseSchema }),
    emailLogin: (body: EmailLogin) => client.post('/auth/email/login', body, { auth: 'none', schema: loginResponseSchema }),
    google: (idToken: string) => client.post('/auth/google', { idToken }, { auth: 'none', schema: loginResponseSchema }),
    telegram: (payload: TelegramLogin) => client.post('/auth/telegram', payload, { auth: 'none', schema: loginResponseSchema }),
  },
  me: {
    get: () => client.get<UserMe>('/me', { auth: 'required', schema: userMeSchema }),
    update: (patch: Partial<Pick<UserMe, 'displayName' | 'hideExplicit' | 'locale'>>) =>
      client.patch<UserMe>('/me', patch, { auth: 'required', schema: userMeSchema }),
    likes: () => client.get('/me/likes', { auth: 'required', schema: paginated(trackSummarySchema) }),
    like: (trackId: string) => client.request('PUT', `/me/likes/${enc(trackId)}`, { auth: 'required' }),
    unlike: (trackId: string) => client.del(`/me/likes/${enc(trackId)}`, { auth: 'required' }),
    follow: (artistId: string) => client.request('PUT', `/me/follows/${enc(artistId)}`, { auth: 'required' }),
    unfollow: (artistId: string) => client.del(`/me/follows/${enc(artistId)}`, { auth: 'required' }),
  },
  catalog: {
    home: () => client.get('/home', { schema: homeSchema }),
    genres: () => client.get('/genres', { schema: z.array(genreSchema) }),
    search: (q: string) => client.get(`/search?q=${enc(q)}`, { schema: searchResultSchema }),
    track: (id: string) => client.get(`/tracks/${enc(id)}`, { schema: trackDetailSchema }),
    stream: (id: string) => client.get(`/tracks/${enc(id)}/stream`, { auth: 'required', schema: streamSchema }),
    artist: (id: string) => client.get(`/artists/${enc(id)}`, { schema: artistDetailSchema }),
    album: (id: string) => client.get(`/albums/${enc(id)}`, { schema: albumDetailSchema }),
    collection: (id: string) => client.get(`/collections/${enc(id)}`, { schema: playlistSchema }),
  },
};
