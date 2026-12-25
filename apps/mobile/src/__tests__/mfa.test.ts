import { userMeSchema } from '@zornavo/shared';
import { z } from 'zod';
import { createApiClient, type Transport } from '@/api/client';
import { loginResponseSchema } from '@/api';
import { createAuthFlows } from '@/auth/flows';
import { isMfaPendingToken, isValidMfaCode, normalizeMfaCode, shouldSignalMfa } from '@/auth/mfa';
import { createMemoryTokenStore } from '@/auth/tokenStore';
import { notificationText } from '@/features/notificationText';
import { i18n } from '@/i18n';

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims: object) => `${b64({ alg: 'HS256' })}.${b64(claims)}.sig`;
const user = {
  id: '00000000-0000-4000-8000-000000000001',
  displayName: 'Ali',
  avatarUrl: null,
  phone: '+998901234567',
  email: null,
  locale: 'uz-Latn',
  roles: ['listener'],
  hideExplicit: false,
  createdAt: '2026-01-01T00:00:00Z',
};

/** API'ning 2FA xatti-harakati: kirish `mfaRequired`, tasdiqlanmagan token bilan himoyalangan yo'l — 403 MFA_REQUIRED. */
function fakeApi() {
  const pending = jwt({ sub: user.id, mfa: false, mfae: true });
  const verified = jwt({ sub: user.id, mfa: true, mfae: true });
  const usedRecovery = new Set<string>();
  const calls: string[] = [];
  const transport: Transport = async ({ method, path, body, headers }) => {
    calls.push(`${method} ${path}`);
    const auth = headers.Authorization?.replace('Bearer ', '');
    const tokens = (at: string) => ({
      user,
      tokens: { accessToken: at, refreshToken: `rt-${at.length}`, expiresIn: 900 },
      transport: 'bearer',
      mfaRequired: at === pending,
    });
    if (path === '/auth/phone/verify') return { status: 200, body: tokens(pending) };
    if (path === '/me') return { status: 200, body: user };
    if (path === '/auth/mfa/verify') {
      if (auth !== pending && auth !== verified)
        return { status: 401, body: { statusCode: 401, code: 'UNAUTHORIZED', message: 'x' } };
      const code = (body as { code: string }).code;
      if (code === '123456' || (code === 'abcd-efgh' && !usedRecovery.has(code))) {
        usedRecovery.add(code);
        return { status: 200, body: tokens(verified) };
      }
      return { status: 400, body: { statusCode: 400, code: 'MFA_INVALID_CODE', message: 'x' } };
    }
    if (auth !== verified)
      return { status: 403, body: { statusCode: 403, code: 'MFA_REQUIRED', message: '2FA' } };
    return { status: 200, body: { items: [], nextCursor: null } };
  };
  return { transport, calls, pending, verified };
}

function setup() {
  const f = fakeApi();
  const store = createMemoryTokenStore();
  const mfaSignals: number[] = [];
  const client = createApiClient({
    transport: f.transport,
    tokenStore: store,
    onMfaRequired: () => mfaSignals.push(1),
  });
  const flows = createAuthFlows({
    requestPhoneOtp: async () => ({ resendAfterSec: 60, ttlSec: 300 }),
    verifyPhoneOtp: (phone, code) =>
      client.post(
        '/auth/phone/verify',
        { phone, code },
        { auth: 'none', schema: loginResponseSchema },
      ),
    emailLogin: async () => {
      throw new Error('unused');
    },
    setTokens: (t) => client.setTokens(t),
    getMe: () => client.get('/me', { auth: 'required', schema: userMeSchema }),
    verifyMfa: (code) =>
      client.post('/auth/mfa/verify', { code }, { auth: 'required', schema: loginResponseSchema }),
  });
  return { ...f, store, client, flows, mfaSignals };
}

describe('SEC2-N01: mobil 2FA', () => {
  it('kod formatlari', () => {
    expect(normalizeMfaCode('12 34 56', 'totp')).toBe('123456');
    expect(normalizeMfaCode('ABCD EFGH', 'recovery')).toBe('abcd-efgh');
    expect(isValidMfaCode('123456', 'totp')).toBe(true);
    expect(isValidMfaCode('1234', 'totp')).toBe(false);
    expect(isValidMfaCode('abcd-efgh', 'recovery')).toBe(true);
    expect(shouldSignalMfa('/me/playlists', 403, 'MFA_REQUIRED')).toBe(true);
    expect(shouldSignalMfa('/auth/mfa/verify', 403, 'MFA_REQUIRED')).toBe(false);
  });

  it('access token: 2FA kutilayotgan sessiyani aniqlash', () => {
    expect(isMfaPendingToken(jwt({ mfa: false, mfae: true }))).toBe(true);
    expect(isMfaPendingToken(jwt({ mfa: true, mfae: true }))).toBe(false);
    expect(isMfaPendingToken(jwt({ mfa: false, mfae: false }))).toBe(false);
    expect(isMfaPendingToken('garbage')).toBe(false);
    expect(isMfaPendingToken(null)).toBe(false);
  });

  it('kirish → mfa_required → 403 MFA_REQUIRED (global signal) → TOTP → kirish ochiladi', async () => {
    const s = setup();
    expect(await s.flows.verifyOtp('+998901234567', '111111')).toEqual({ kind: 'mfa_required' });
    expect((await s.store.get())?.accessToken).toBe(s.pending);
    await expect(
      s.client.get('/me/playlists', { auth: 'required', schema: z.any() }),
    ).rejects.toMatchObject({ statusCode: 403, code: 'MFA_REQUIRED' });
    expect(s.mfaSignals).toHaveLength(1);
    expect(await s.flows.verifyMfa('12345', 'totp')).toEqual({ kind: 'invalid_format' });
    expect(await s.flows.verifyMfa('654321', 'totp')).toEqual({ kind: 'invalid_code' });
    expect(s.mfaSignals).toHaveLength(1);
    const ok = await s.flows.verifyMfa('123456', 'totp');
    expect(ok).toMatchObject({ kind: 'ok', user: { id: user.id } });
    expect((await s.store.get())?.accessToken).toBe(s.verified);
    await expect(
      s.client.get('/me/playlists', { auth: 'required', schema: z.any() }),
    ).resolves.toEqual({ items: [], nextCursor: null });
  });

  it('tiklash kodi: bir marta ishlaydi', async () => {
    const s = setup();
    await s.flows.verifyOtp('+998901234567', '111111');
    expect(await s.flows.verifyMfa('ABCD EFGH', 'recovery')).toMatchObject({ kind: 'ok' });
    await s.flows.verifyOtp('+998901234567', '111111');
    expect(await s.flows.verifyMfa('abcd-efgh', 'recovery')).toEqual({ kind: 'invalid_code' });
  });
});

describe('notifications.legal_update (4 til)', () => {
  it.each(['uz-Latn', 'uz-Cyrl', 'ru', 'en'])('%s', async (lng) => {
    await i18n.changeLanguage(lng);
    const r = notificationText(
      {
        titleKey: 'notifications.legal_update',
        params: { document: 'Shartlar', date: '2027-01-25', version: 2 },
      },
      i18n.t,
      lng,
    );
    expect(r.title).toContain('Shartlar');
    // Sana joriy tilda formatlanadi ("25-yanvar, 2027", "25 января 2027", "January 25, 2027").
    expect(r.body).toContain('2027');
    expect(r.body).toContain('25');
    expect(r.body).not.toMatch(/\{\{|notifications\./);
  });
  it("noma'lum kalit — umumiy matn", async () => {
    await i18n.changeLanguage('en');
    expect(
      notificationText({ titleKey: 'notifications.other_thing', params: null }, i18n.t),
    ).toEqual({ title: 'New notification', body: null });
  });
});
