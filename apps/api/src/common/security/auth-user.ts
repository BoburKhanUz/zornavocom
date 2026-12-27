import type { Role } from '@zornavo/shared';

/** Access token ichidagi va so'rovga biriktiriladigan foydalanuvchi ma'lumoti. */
export interface AuthUser {
  id: string;
  sessionId: string;
  roles: Role[];
  /** Shu sessiyada 2FA tasdiqlanganmi. */
  mfa: boolean;
  /** Foydalanuvchida 2FA yoqilganmi. */
  mfaEnabled: boolean;
  /** Token qayerdan olindi: Authorization sarlavhasi yoki cookie. */
  via: 'bearer' | 'cookie';
}

/** Admin panelga kirish belgisi. Aniq vakolatlar — PermissionService (AdminRole + Permission). */
export const STAFF_ROLE: Role = 'staff';

export const isStaff = (roles: readonly Role[]) => roles.includes(STAFF_ROLE);
