/**
 * Mock: kirish usullari (bog'lash/uzish) — haqiqiy API qoidalarini taqlid qiladi: step-up (5 daqiqa),
 * PROVIDER_ALREADY_LINKED, IDENTITY_IN_USE (demo qiymatlar), LAST_IDENTITY (kamida bitta TASDIQLANGAN usul qoladi),
 * bog'langan email havola ochilguncha tasdiqlanmagan.
 */
import {
  emailLoginSchema,
  linkEmailSchema,
  otpCodeSchema,
  uzPhoneSchema,
  type AuthProvider,
  type IdentityInfo,
  type StepUpRequest,
  type UserMe,
} from '@zornavo/shared';
import { ApiError, ERROR_CODES } from '../errors';
import { MOCK_OTP_CODE } from './seed';

export interface MockIdentityState {
  identities?: IdentityInfo[];
  stepUpAt?: number;
}

/** Demo: boshqa akkauntga "band" qiymatlar (IDENTITY_IN_USE holatini ko'rish uchun). */
export const MOCK_TAKEN_PHONE = '+998900000000';
export const MOCK_TAKEN_EMAIL = 'taken@zornavo.uz';
const STEP_UP_MS = 5 * 60_000;

const fail = (statusCode: number, code: string, message: string): never => {
  throw new ApiError({ statusCode, code, message });
};
const maskPhone = (p: string) => `${p.slice(0, 6)}***${p.slice(-4)}`;
const maskEmail = (e: string) => {
  const [local = '', domain = ''] = e.split('@');
  return `${local.slice(0, 2)}***@${domain}`;
};
let seq = 0;
const newId = () =>
  `00000000-0000-4000-9000-${String(Date.now() % 1e9).padStart(9, '0')}${String(++seq % 1000).padStart(3, '0')}`;

export function makeIdentity(
  provider: AuthProvider,
  patch: Partial<IdentityInfo> = {},
): IdentityInfo {
  const label =
    { phone: 'Telefon', email: 'Email', google: 'Google', apple: 'Apple', telegram: 'Telegram' }[
      provider
    ] ?? provider;
  return {
    id: newId(),
    provider,
    label,
    createdAt: new Date().toISOString(),
    lastLoginAt: null,
    verified: true,
    detail: null,
    ...patch,
  };
}

export function createMockIdentityApi(deps: {
  state: MockIdentityState;
  save(): void;
  requireUser(): UserMe;
}) {
  const { state, save, requireUser } = deps;

  const list = (): IdentityInfo[] => {
    const user = requireUser();
    if (!state.identities) {
      const seeded: IdentityInfo[] = [];
      if (user.phone)
        seeded.push(
          makeIdentity('phone', {
            label: maskPhone(user.phone),
            detail: maskPhone(user.phone),
            createdAt: user.createdAt,
          }),
        );
      if (user.email)
        seeded.push(
          makeIdentity('email', {
            label: maskEmail(user.email),
            detail: maskEmail(user.email),
            createdAt: user.createdAt,
          }),
        );
      if (!seeded.length)
        seeded.push(
          makeIdentity('google', {
            label: 'Google',
            detail: 'de***@gmail.com',
            createdAt: user.createdAt,
          }),
        );
      state.identities = seeded;
      save();
    }
    return state.identities;
  };
  const requireStepUp = () => {
    requireUser();
    if (!state.stepUpAt || Date.now() - state.stepUpAt > STEP_UP_MS)
      fail(403, ERROR_CODES.stepUpRequired, 'Step-up required');
  };
  const add = (identity: IdentityInfo): IdentityInfo[] => {
    const current = list();
    if (current.some((i) => i.provider === identity.provider))
      fail(409, 'PROVIDER_ALREADY_LINKED', 'Already linked');
    state.identities = [...current, identity];
    save();
    return state.identities;
  };

  return {
    identities: list,
    stepUp(body: StepUpRequest) {
      requireUser();
      if (body.method === 'password' && body.password.length < 8)
        fail(401, ERROR_CODES.invalidCredentials, 'Wrong password');
      if ((body.method === 'sms' || body.method === 'totp') && body.code !== MOCK_OTP_CODE)
        fail(400, ERROR_CODES.otpInvalid, 'Wrong code');
      state.stepUpAt = Date.now();
      save();
      return { reauthenticatedAt: new Date(state.stepUpAt).toISOString() };
    },
    requestStepUpSms() {
      const user = requireUser();
      if (!user.phone && !list().some((i) => i.provider === 'phone'))
        fail(400, 'NO_PHONE', 'No phone');
      return { sent: true as const, retryAfterSec: 60, expiresInSec: 300 };
    },
    linkPhoneRequest(phone: string) {
      requireStepUp();
      if (!uzPhoneSchema.safeParse(phone).success) fail(400, 'VALIDATION_ERROR', 'Invalid phone');
      return { sent: true as const, retryAfterSec: 60, expiresInSec: 300 };
    },
    linkPhoneVerify({ phone, code }: { phone: string; code: string }) {
      requireStepUp();
      if (!otpCodeSchema.safeParse(code).success || code !== MOCK_OTP_CODE)
        fail(400, ERROR_CODES.otpInvalid, 'Wrong code');
      const normalized = uzPhoneSchema.parse(phone);
      if (normalized === MOCK_TAKEN_PHONE) fail(409, 'IDENTITY_IN_USE', 'In use');
      return add(
        makeIdentity('phone', { label: maskPhone(normalized), detail: maskPhone(normalized) }),
      );
    },
    linkEmail(input: { email: string; password: string }) {
      requireStepUp();
      const p = linkEmailSchema.safeParse(input);
      if (!p.success || !emailLoginSchema.safeParse(input).success)
        fail(400, 'VALIDATION_ERROR', 'Invalid input');
      const email = input.email.trim().toLowerCase();
      if (email === MOCK_TAKEN_EMAIL) fail(409, 'IDENTITY_IN_USE', 'In use');
      if (process.env.NODE_ENV !== 'production')
        console.info(`[mock] email tasdiqlash havolasi yuborildi: ${email}`);
      return add(
        makeIdentity('email', {
          label: maskEmail(email),
          detail: maskEmail(email),
          verified: false,
        }),
      );
    },
    linkGoogle() {
      requireStepUp();
      return add(makeIdentity('google', { label: 'Google', detail: 'de***@gmail.com' }));
    },
    linkApple() {
      requireStepUp();
      return add(
        makeIdentity('apple', {
          label: 'Apple',
          detail: 'x7***@privaterelay.appleid.com',
          privateRelay: true,
        }),
      );
    },
    linkTelegram(input: { username?: string }) {
      requireStepUp();
      return add(
        makeIdentity('telegram', {
          label: 'Telegram',
          detail: `@${input.username ?? 'zornavo_demo'}`,
        }),
      );
    },
    unlinkIdentity(id: string) {
      requireStepUp();
      const current = list();
      const target =
        current.find((i) => i.id === id) ?? fail(404, ERROR_CODES.notFound, 'Not found');
      if (!current.some((i) => i.id !== target.id && i.verified !== false))
        fail(400, 'LAST_IDENTITY', 'Last identity');
      state.identities = current.filter((i) => i.id !== id);
      save();
      return state.identities;
    },
  };
}
