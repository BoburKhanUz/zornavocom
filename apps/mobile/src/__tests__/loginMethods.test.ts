import { CLIENT_ENDPOINTS as EP, identitySchema, type IdentityInfo } from '@zornavo/shared';
import { z } from 'zod';
import { createApiClient } from '@/api/client';
import { loginResponseSchema } from '@/api';
import { MOCK_OTP_CODE } from '@/api/mock/data';
import { MOCK_TAKEN_EMAIL, MOCK_TAKEN_PHONE } from '@/api/mock/identities';
import { createMockServer } from '@/api/mock/server';
import { createMemoryTokenStore } from '@/auth/tokenStore';
import { canUnlink, missingProviders, stepUpMethods } from '@/features/loginMethods';

const list = z.array(identitySchema);
const PHONE = '+998901112233';

async function setup() {
  let now = 2_000_000;
  const server = createMockServer({ now: () => now });
  const client = createApiClient({
    transport: server.transport,
    tokenStore: createMemoryTokenStore(),
    now: () => now,
  });
  await client.post(EP.auth.phoneRequest, { phone: PHONE }, { auth: 'none' });
  const login = await client.post(
    EP.auth.phoneVerify,
    { phone: PHONE, code: MOCK_OTP_CODE },
    { auth: 'none', schema: loginResponseSchema },
  );
  await client.setTokens(login);
  const code = async (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: { code?: string }) => e.code ?? 'UNKNOWN',
    );
  return { client, code, tick: (ms: number) => (now += ms) };
}

describe('login methods rules (mobile = web = API)', () => {
  const id = (provider: IdentityInfo['provider'], verified = true, n = 1): IdentityInfo => ({
    id: `00000000-0000-4000-8000-00000000000${n}`,
    provider,
    label: provider,
    createdAt: '2026-01-01T00:00:00Z',
    lastLoginAt: null,
    verified,
    detail: null,
  });
  it('never allows removing the last verified method', () => {
    const phone = id('phone', true, 1);
    const email = id('email', false, 2);
    expect(canUnlink([phone], phone.id)).toBe(false);
    expect(canUnlink([phone, email], phone.id)).toBe(false);
    expect(canUnlink([phone, email], email.id)).toBe(true);
  });
  it('offers missing providers and step-up methods from verified identities', () => {
    expect(missingProviders([id('phone')], { google: true, apple: false, telegram: true })).toEqual(
      ['email', 'google', 'telegram'],
    );
    expect(
      stepUpMethods(
        [id('phone', true, 1), id('google', true, 2)],
        { google: true, apple: true, telegram: true },
        false,
      ),
    ).toEqual(['sms', 'google']);
    expect(
      stepUpMethods([id('phone')], { google: true, apple: true, telegram: true }, true),
    ).toEqual(['totp']);
  });
});

describe('mock API: /auth/identities, /auth/link/*, step-up', () => {
  it('requires step-up, links, rejects duplicates/in-use values, keeps last verified method', async () => {
    const { client, code, tick } = await setup();
    const initial = await client.get(EP.auth.identities, { auth: 'required', schema: list });
    expect(initial.map((i) => i.provider)).toEqual(['phone']);
    expect(
      await code(
        client.post(EP.auth.linkGoogle, { idToken: 'mock-google-id-token' }, { auth: 'required' }),
      ),
    ).toBe('STEP_UP_REQUIRED');

    await client.post(EP.auth.stepUpSms, {}, { auth: 'required' });
    expect(
      await code(
        client.post(EP.auth.stepUp, { method: 'sms', code: '000000' }, { auth: 'required' }),
      ),
    ).toBe('OTP_INVALID');
    await client.post(EP.auth.stepUp, { method: 'sms', code: MOCK_OTP_CODE }, { auth: 'required' });

    const g = await client.post(
      EP.auth.linkGoogle,
      { idToken: 'mock-google-id-token' },
      { auth: 'required', schema: list },
    );
    expect(g.map((i) => i.provider)).toEqual(['phone', 'google']);
    expect(
      await code(
        client.post(EP.auth.linkGoogle, { idToken: 'mock-google-id-token' }, { auth: 'required' }),
      ),
    ).toBe('PROVIDER_ALREADY_LINKED');
    expect(
      await code(
        client.post(
          EP.auth.linkEmail,
          { email: MOCK_TAKEN_EMAIL, password: 'Passw0rd!' },
          { auth: 'required' },
        ),
      ),
    ).toBe('IDENTITY_IN_USE');
    const e = await client.post(
      EP.auth.linkEmail,
      { email: 'me@zornavo.uz', password: 'Passw0rd!' },
      { auth: 'required', schema: list },
    );
    expect(e.find((i) => i.provider === 'email')?.verified).toBe(false);
    const a = await client.post(
      EP.auth.linkApple,
      { identityToken: 'mock.apple.identity.token.000' },
      { auth: 'required', schema: list },
    );
    expect(a.find((i) => i.provider === 'apple')?.privateRelay).toBe(true);

    const phoneId = a.find((i) => i.provider === 'phone')!.id;
    for (const p of ['google', 'apple'] as const) {
      const target = (
        await client.get(EP.auth.identities, { auth: 'required', schema: list })
      ).find((i) => i.provider === p)!;
      await client.del(EP.auth.identity(target.id), { auth: 'required', schema: list });
    }
    expect(await code(client.del(EP.auth.identity(phoneId), { auth: 'required' }))).toBe(
      'LAST_IDENTITY',
    );

    // step-up 5 daqiqadan keyin eskiradi
    tick(6 * 60_000);
    expect(
      await code(
        client.post(EP.auth.linkPhoneRequest, { phone: MOCK_TAKEN_PHONE }, { auth: 'required' }),
      ),
    ).toBe('STEP_UP_REQUIRED');
  });
});
