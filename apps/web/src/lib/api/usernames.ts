import {
  USERNAME_ENDPOINTS as EP,
  usernameAvailabilitySchema,
  usernameProfileSchema,
  usernameStatusSchema,
  type UsernameAvailability,
  type UsernameProfile,
  type UsernameStatus,
} from '@zornavo/shared';
import type { HttpRequest } from './social';

/**
 * Ommaviy `@username`: holat, bandlikni tekshirish, o'rnatish va `/u/<nom>` profili.
 * Kontrakt: `@zornavo/shared` contracts/usernames. HTTP va mock bir xil interfeysda.
 */
export interface UsernamesApi {
  status(): Promise<UsernameStatus>;
  check(username: string): Promise<UsernameAvailability>;
  set(username: string): Promise<UsernameStatus>;
  profile(username: string): Promise<UsernameProfile>;
}

export function createHttpUsernamesApi(request: HttpRequest): UsernamesApi {
  return {
    status: () => request(EP.status, { schema: usernameStatusSchema }),
    check: (username) => request(EP.availability(username), { schema: usernameAvailabilitySchema }),
    set: (username) =>
      request(EP.set, { method: 'PUT', body: { username }, schema: usernameStatusSchema }),
    profile: (username) => request(EP.profile(username), { schema: usernameProfileSchema }),
  };
}
