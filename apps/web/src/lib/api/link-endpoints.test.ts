import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpApi } from './http';

type Call = { url: string; init: RequestInit };
const identity = {
  id: '00000000-0000-7000-8000-000000000001',
  provider: 'google',
  label: 'Google',
  createdAt: '2026-12-01T00:00:00Z',
  lastLoginAt: null,
  verified: true,
  detail: 'de***@gmail.com',
};

describe("web HTTP klienti — kirish usullarini bog'lash endpointlari", () => {
  let calls: Call[];
  beforeEach(() => {
    calls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        const body =
          url.endsWith('/request') || url.endsWith('/step-up/sms')
            ? { sent: true, retryAfterSec: 60, expiresInSec: 300 }
            : [identity];
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("yo'llar, metodlar va body API kontraktiga mos", async () => {
    const api = createHttpApi('https://api.test');
    await api.auth.requestStepUpSms();
    await api.auth.linkPhoneRequest('+998901234567');
    await api.auth.linkPhoneVerify({ phone: '+998901234567', code: '123456' });
    await api.auth.linkEmail({ email: 'a@b.uz', password: 'Passw0rd!' });
    await api.auth.linkGoogle({ idToken: 'tok-1234567890' });
    await api.auth.linkApple({ identityToken: 'x'.repeat(30), nonce: 'nonce-123' });
    await api.auth.linkTelegram({ id: 1, auth_date: 1, hash: 'h' });
    const list = await api.auth.unlinkIdentity(identity.id);
    expect(list[0]).toMatchObject({ provider: 'google', verified: true });
    expect(
      calls.map((c) => `${c.init.method ?? 'GET'} ${c.url.replace('https://api.test', '')}`),
    ).toEqual([
      'POST /auth/step-up/sms',
      'POST /auth/link/phone/request',
      'POST /auth/link/phone/verify',
      'POST /auth/link/email',
      'POST /auth/link/google',
      'POST /auth/link/apple',
      'POST /auth/link/telegram',
      `DELETE /auth/identities/${identity.id}`,
    ]);
    expect(JSON.parse(String(calls[2]!.init.body))).toEqual({
      phone: '+998901234567',
      code: '123456',
    });
  });
});
