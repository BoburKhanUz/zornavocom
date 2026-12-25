import { userMeSchema } from '@zornavo/shared';
import { createApiClient, type StoredTokens } from '@/api/client';
import { ApiError } from '@/api/errors';
import { loginResponseSchema, otpRequestResponseSchema } from '@/api';
import { MOCK_CAPTCHA_PHONE, MOCK_OTP_CODE } from '@/api/mock/data';
import { createMockServer } from '@/api/mock/server';
import { createAuthFlows } from '@/auth/flows';
import { createMemoryTokenStore } from '@/auth/tokenStore';
import {
  extractLocalDigits,
  formatLocalPhone,
  resendRemaining,
  sanitizeOtp,
  toE164,
  validateLocalPhone,
} from '@/auth/phone';

function setup() {
  let now = 1_000_000;
  const server = createMockServer({ now: () => now });
  const tokens = createMemoryTokenStore();
  const ended: string[] = [];
  const client = createApiClient({
    transport: server.transport,
    tokenStore: tokens,
    now: () => now,
    onSessionEnd: (r) => ended.push(r),
  });
  const flows = createAuthFlows({
    requestPhoneOtp: (phone, captcha) =>
      client.post('/auth/phone/request', captcha ? { phone, captchaToken: captcha } : { phone }, {
        auth: 'none',
        schema: otpRequestResponseSchema,
      }),
    verifyPhoneOtp: (phone, code) =>
      client.post(
        '/auth/phone/verify',
        { phone, code },
        { auth: 'none', schema: loginResponseSchema },
      ),
    emailLogin: (body) =>
      client.post('/auth/email/login', body, { auth: 'none', schema: loginResponseSchema }),
    setTokens: (t) => client.setTokens(t),
    getMe: () => client.get('/me', { auth: 'required', schema: userMeSchema }),
    now: () => now,
  });
  return { server, tokens, client, flows, ended, tick: (ms: number) => (now += ms) };
}

const PHONE = '+998901234567';

describe('phone helpers', () => {
  it('formats and validates Uzbek numbers', () => {
    expect(extractLocalDigits('+998 (90) 123-45-67')).toBe('901234567');
    expect(extractLocalDigits('90 12')).toBe('9012');
    expect(formatLocalPhone('901234567')).toBe('90 123 45 67');
    expect(formatLocalPhone('9012')).toBe('90 12');
    expect(toE164('901234567')).toBe(PHONE);
    expect(validateLocalPhone('90123')).toBe('incomplete');
    expect(validateLocalPhone('121234567')).toBe('unknown_operator');
    expect(validateLocalPhone('991234567')).toBe('ok');
  });

  it('computes the resend countdown', () => {
    expect(resendRemaining(0, 60, 0)).toBe(60);
    expect(resendRemaining(0, 60, 59_100)).toBe(1);
    expect(resendRemaining(0, 60, 61_000)).toBe(0);
  });

  it('extracts the OTP from pasted SMS text', () => {
    expect(sanitizeOtp("Zo'rNavo kodi: 123456. Hech kimga bermang")).toBe('123456');
  });
});

describe('auth flow', () => {
  it('requests an OTP and enforces the resend rate limit', async () => {
    const { flows, tick } = setup();
    const first = await flows.requestOtp(PHONE);
    expect(first).toMatchObject({ kind: 'sent', resendAfterSec: 60 });
    const second = await flows.requestOtp(PHONE);
    expect(second).toMatchObject({ kind: 'rate_limited' });
    tick(61_000);
    expect((await flows.requestOtp(PHONE)).kind).toBe('sent');
  });

  it('asks for a captcha when the API requires it and succeeds with a token', async () => {
    const { flows } = setup();
    expect(await flows.requestOtp(MOCK_CAPTCHA_PHONE)).toEqual({ kind: 'captcha' });
    expect((await flows.requestOtp(MOCK_CAPTCHA_PHONE, 'turnstile-token')).kind).toBe('sent');
  });

  it('rejects a wrong code without storing tokens', async () => {
    const { flows, tokens } = setup();
    await flows.requestOtp(PHONE);
    expect(await flows.verifyOtp(PHONE, '000000')).toEqual({ kind: 'invalid_code' });
    expect(await tokens.get()).toBeNull();
  });

  it('signs a new user in and asks for a name', async () => {
    const { flows, tokens } = setup();
    await flows.requestOtp(PHONE);
    const res = await flows.verifyOtp(PHONE, MOCK_OTP_CODE);
    expect(res.kind).toBe('ok');
    if (res.kind === 'ok') {
      expect(res.needsName).toBe(true);
      expect(res.user.phone).toBe(PHONE);
    }
    expect(await tokens.get()).not.toBeNull();
  });

  it('logs in with email and maps bad credentials', async () => {
    const { flows } = setup();
    expect(await flows.loginWithEmail('demo@zornavo.com', 'wrong')).toEqual({
      kind: 'invalid_credentials',
    });
    const ok = await flows.loginWithEmail(' demo@zornavo.com ', 'zornavo123');
    expect(ok).toMatchObject({ kind: 'ok', needsName: false });
  });
});

describe('token refresh', () => {
  async function signedIn() {
    const ctx = setup();
    await ctx.flows.requestOtp(PHONE);
    await ctx.flows.verifyOtp(PHONE, MOCK_OTP_CODE);
    return ctx;
  }

  it('refreshes proactively before expiry and rotates the refresh token', async () => {
    const ctx = await signedIn();
    const before = (await ctx.tokens.get()) as StoredTokens;
    ctx.tick(900_000); // access token expired
    const me = await ctx.client.get('/me', { auth: 'required', schema: userMeSchema });
    expect(me.phone).toBe(PHONE);
    const after = (await ctx.tokens.get()) as StoredTokens;
    expect(after.refreshToken).not.toBe(before.refreshToken);
    expect(after.accessToken).not.toBe(before.accessToken);
  });

  it('retries once after a 401 using a refreshed token', async () => {
    const ctx = await signedIn();
    ctx.server.expireAccessTokens();
    const me = await ctx.client.get('/me', { auth: 'required', schema: userMeSchema });
    expect(me.phone).toBe(PHONE);
  });

  it('deduplicates concurrent refreshes (single flight)', async () => {
    const ctx = await signedIn();
    ctx.tick(900_000);
    const results = await Promise.all([
      ctx.client.get('/me', { auth: 'required', schema: userMeSchema }),
      ctx.client.get('/me', { auth: 'required', schema: userMeSchema }),
      ctx.client.get('/home'),
    ]);
    expect(results).toHaveLength(3);
    expect(ctx.ended).toEqual([]);
  });

  it('ends the session when a refresh token is reused', async () => {
    const ctx = await signedIn();
    const stolen = (await ctx.tokens.get()) as StoredTokens;
    ctx.tick(900_000);
    await ctx.client.get('/me', { auth: 'required' }); // legitimate rotation
    // Attacker replays the old refresh token → the whole family is revoked.
    await ctx.tokens.set({ ...stolen, expiresAt: 0 });
    await expect(ctx.client.get('/me', { auth: 'required' })).rejects.toBeInstanceOf(ApiError);
    expect(ctx.ended).toEqual(['refresh_reused']);
    expect(await ctx.tokens.get()).toBeNull();
  });

  it('does not replay an already rotated refresh token after a late 401', async () => {
    const tokens = createMemoryTokenStore();
    await tokens.set({
      accessToken: 'a1',
      refreshToken: 'r1',
      expiresIn: 900,
      expiresAt: Date.now() + 900_000,
    });
    const ended: string[] = [];
    let refreshCalls = 0;
    let rotated!: () => void;
    const rotatedP = new Promise<void>((r) => (rotated = r));
    let staleCalls = 0;
    const client = createApiClient({
      tokenStore: tokens,
      onSessionEnd: (r) => ended.push(r),
      transport: async (req) => {
        if (req.path === '/auth/refresh') {
          refreshCalls += 1;
          const used = (req.body as { refreshToken: string }).refreshToken;
          if (used !== 'r1' || refreshCalls > 1)
            return {
              status: 401,
              body: { statusCode: 401, code: 'REFRESH_TOKEN_REUSED', message: 'reused' },
            };
          setTimeout(rotated, 0);
          return { status: 200, body: { accessToken: 'a2', refreshToken: 'r2', expiresIn: 900 } };
        }
        if (req.headers.Authorization === 'Bearer a1') {
          staleCalls += 1;
          // B so'rovining 401 javobi A tokenni aylantirib bo'lgandan keyin keladi.
          if (staleCalls === 2) await rotatedP;
          return {
            status: 401,
            body: { statusCode: 401, code: 'UNAUTHORIZED', message: 'expired' },
          };
        }
        return { status: 200, body: { ok: true } };
      },
    });
    await expect(Promise.all([client.get('/a'), client.get('/b')])).resolves.toEqual([
      { ok: true },
      { ok: true },
    ]);
    expect(refreshCalls).toBe(1);
    expect(ended).toEqual([]);
    expect((await tokens.get())?.refreshToken).toBe('r2');
  });

  it('keeps the session and maps offline refresh failures to NETWORK_ERROR', async () => {
    const tokens = createMemoryTokenStore();
    await tokens.set({ accessToken: 'a', refreshToken: 'r', expiresIn: 900, expiresAt: 0 });
    const ended: string[] = [];
    const client = createApiClient({
      transport: async () => {
        throw new TypeError('Network request failed');
      },
      tokenStore: tokens,
      onSessionEnd: (r) => ended.push(r),
    });
    await expect(client.get('/me', { auth: 'required' })).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
    expect(ended).toEqual([]);
    expect(await tokens.get()).not.toBeNull();
  });

  it('does not send requests that require auth without tokens', async () => {
    const ctx = setup();
    await expect(ctx.client.get('/me', { auth: 'required' })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('maps transport failures to NETWORK_ERROR', async () => {
    const client = createApiClient({
      transport: async () => {
        throw new TypeError('Network request failed');
      },
      tokenStore: createMemoryTokenStore(),
    });
    await expect(client.get('/home')).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });
});
