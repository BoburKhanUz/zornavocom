import {
  linkEmailSchema,
  linkPhoneVerifySchema,
  phoneOtpRequestSchema,
  type AuthProvider,
  type IdentityInfo,
  type UserMe,
} from '@zornavo/shared';
import type { TransportResponse } from '../client';
import { MOCK_OTP_CODE, mockId } from './data';

/**
 * Mock: kirish usullari (`/auth/identities`, `/auth/link/*`, `/auth/step-up*`). API qoidalari: step-up 5 daqiqa,
 * PROVIDER_ALREADY_LINKED, IDENTITY_IN_USE (demo qiymatlar), LAST_IDENTITY (kamida bitta TASDIQLANGAN usul qoladi),
 * bog'langan email havola ochilguncha tasdiqlanmagan.
 */
export const MOCK_TAKEN_PHONE = '+998900000000';
export const MOCK_TAKEN_EMAIL = 'taken@zornavo.uz';
const STEP_UP_MS = 5 * 60_000;

const json = (status: number, body: unknown): TransportResponse => ({ status, body });
const error = (statusCode: number, code: string, message: string) =>
  json(statusCode, { statusCode, code, message });
const maskPhone = (p: string) => `${p.slice(0, 6)}***${p.slice(-4)}`;
const maskEmail = (e: string) => {
  const [local = '', domain = ''] = e.split('@');
  return `${local.slice(0, 2)}***@${domain}`;
};

export function createMockIdentityRoutes(deps: {
  now(): number;
  user(id: string): UserMe | undefined;
}) {
  const store = new Map<string, IdentityInfo[]>();
  const stepUpAt = new Map<string, number>();
  let seq = 0;
  const make = (provider: AuthProvider, patch: Partial<IdentityInfo> = {}): IdentityInfo => ({
    id: mockId('e7', ++seq),
    provider,
    label: provider,
    createdAt: new Date(deps.now()).toISOString(),
    lastLoginAt: null,
    verified: true,
    detail: null,
    ...patch,
  });
  const list = (userId: string) => {
    let l = store.get(userId);
    if (!l) {
      const u = deps.user(userId);
      l = [];
      if (u?.phone) l.push(make('phone', { detail: maskPhone(u.phone), createdAt: u.createdAt }));
      if (u?.email) l.push(make('email', { detail: maskEmail(u.email), createdAt: u.createdAt }));
      if (!l.length) l.push(make('google', { detail: 'de***@gmail.com', createdAt: u?.createdAt }));
      store.set(userId, l);
    }
    return l;
  };
  const add = (userId: string, identity: IdentityInfo) => {
    const l = list(userId);
    if (l.some((i) => i.provider === identity.provider))
      return error(409, 'PROVIDER_ALREADY_LINKED', 'Already linked');
    const next = [...l, identity];
    store.set(userId, next);
    return json(200, next);
  };
  const fresh = (userId: string) => (stepUpAt.get(userId) ?? 0) > deps.now() - STEP_UP_MS;

  /** Marshrut bu modulga tegishli bo'lmasa — `null`. */
  return function handle(
    route: string,
    id: string,
    userId: string | null,
    body: Record<string, unknown>,
  ): TransportResponse | null {
    const mine =
      route.startsWith('GET /auth/identities') ||
      route.startsWith('DELETE /auth/identities') ||
      route.startsWith('POST /auth/link/') ||
      route.startsWith('POST /auth/step-up');
    if (!mine) return null;
    if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
    switch (route) {
      case 'GET /auth/identities':
        return json(200, list(userId));
      case 'POST /auth/step-up/sms':
        return list(userId).some((i) => i.provider === 'phone')
          ? json(200, { sent: true, retryAfterSec: 60, expiresInSec: 300 })
          : error(400, 'NO_PHONE', 'No phone');
      case 'POST /auth/step-up': {
        const m = body.method;
        if (
          m === 'password'
            ? String(body.password ?? '').length < 8
            : (m === 'sms' || m === 'totp') && body.code !== MOCK_OTP_CODE
        ) {
          return m === 'password'
            ? error(401, 'INVALID_CREDENTIALS', 'Wrong password')
            : error(400, 'OTP_INVALID', 'Wrong code');
        }
        stepUpAt.set(userId, deps.now());
        return json(200, { reauthenticatedAt: new Date(deps.now()).toISOString() });
      }
    }
    if (!fresh(userId)) return error(403, 'STEP_UP_REQUIRED', 'Step-up required');
    switch (route) {
      case 'POST /auth/link/phone/request':
        return phoneOtpRequestSchema.safeParse(body).success
          ? json(200, { sent: true, retryAfterSec: 60, expiresInSec: 300 })
          : error(400, 'VALIDATION_ERROR', 'Invalid phone');
      case 'POST /auth/link/phone/verify': {
        const p = linkPhoneVerifySchema.safeParse(body);
        if (!p.success) return error(400, 'VALIDATION_ERROR', 'Invalid payload');
        if (p.data.code !== MOCK_OTP_CODE) return error(400, 'OTP_INVALID', 'Wrong code');
        if (p.data.phone === MOCK_TAKEN_PHONE) return error(409, 'IDENTITY_IN_USE', 'In use');
        return add(userId, make('phone', { detail: maskPhone(p.data.phone) }));
      }
      case 'POST /auth/link/email': {
        const p = linkEmailSchema.safeParse(body);
        if (!p.success) return error(400, 'VALIDATION_ERROR', 'Invalid payload');
        const email = p.data.email.toLowerCase();
        if (email === MOCK_TAKEN_EMAIL) return error(409, 'IDENTITY_IN_USE', 'In use');
        return add(userId, make('email', { detail: maskEmail(email), verified: false }));
      }
      case 'POST /auth/link/google':
        return add(userId, make('google', { detail: 'de***@gmail.com' }));
      case 'POST /auth/link/apple':
        return add(
          userId,
          make('apple', { detail: 'x7***@privaterelay.appleid.com', privateRelay: true }),
        );
      case 'POST /auth/link/telegram':
        return add(
          userId,
          make('telegram', {
            detail: `@${typeof body.username === 'string' ? body.username : 'zornavo_demo'}`,
          }),
        );
      case 'DELETE /auth/identities/:id': {
        const l = list(userId);
        const target = l.find((i) => i.id === id);
        if (!target) return error(404, 'NOT_FOUND', 'Not found');
        if (!l.some((i) => i.id !== id && i.verified !== false))
          return error(400, 'LAST_IDENTITY', 'Last identity');
        const next = l.filter((i) => i.id !== id);
        store.set(userId, next);
        return json(200, next);
      }
      default:
        return error(404, 'NOT_FOUND', 'Not found');
    }
  };
}
