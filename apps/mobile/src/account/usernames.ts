import {
  USERNAME_ENDPOINTS as EP,
  normalizeUsername,
  usernameAvailabilitySchema,
  usernameIssue,
  usernamePath,
  usernameProfileSchema,
  usernameStatusSchema,
  type UsernameAvailability,
  type UsernameProfile,
  type UsernameStatus,
} from '@zornavo/shared';
import { client } from '@/api';

/**
 * Ommaviy `@username` (W35): holat, bandlikni tekshirish, o'rnatish va nom bo'yicha profil.
 * Kontrakt `@zornavo/shared` contracts/usernames; mock rejimda mock server javob beradi.
 */
export const usernamesApi = {
  status: (): Promise<UsernameStatus> =>
    client.get(EP.status, { auth: 'required', schema: usernameStatusSchema }),
  check: (username: string): Promise<UsernameAvailability> =>
    client.get(EP.availability(username), { auth: 'required', schema: usernameAvailabilitySchema }),
  set: (username: string): Promise<UsernameStatus> =>
    client.request('PUT', EP.set, {
      body: { username },
      auth: 'required',
      schema: usernameStatusSchema,
    }),
  profile: (username: string): Promise<UsernameProfile> =>
    client.get(EP.profile(username), { auth: 'optional', schema: usernameProfileSchema }),
};

export const usernameKeys = {
  status: ['account', 'username'] as const,
  profile: (u: string) => ['users', 'by-username', normalizeUsername(u)] as const,
};

/** Bandlikni so'rashdan oldin — tarmoqsiz holat: bo'sh/joriy — `idle`, strukturaviy xato — kod, aks holda null (server tekshiradi). */
export function localUsernameCheck(
  raw: string,
  current: string | null,
): { kind: 'idle' } | { kind: 'invalid'; code: string } | null {
  const v = normalizeUsername(raw);
  if (!v || v === current) return { kind: 'idle' };
  const code = usernameIssue(v);
  return code ? { kind: 'invalid', code } : null;
}

/** Ulashiladigan profil havolasi (`https://zornavo.com/u/<nom>`). */
export const usernameUrl = (webUrl: string, username: string) =>
  `${webUrl.replace(/\/$/, '')}${usernamePath(username)}`;
