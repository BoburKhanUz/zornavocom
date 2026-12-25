import { generateKeyPairSync } from 'node:crypto';
import { IntegrationTesterService, type FetchFn } from './integration-tester.service';
import type { SmtpProbe } from './smtp-probe';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function make(
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response>,
  smtp: SmtpProbe = async () => ({ code: 'OK' }),
) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return fetchImpl(url, init);
  }) as unknown as FetchFn;
  return { svc: new IntegrationTesterService(fetchFn, smtp), calls };
}

const TOKEN = '123456:SECRET-BOT-TOKEN-abcdef';

describe('IntegrationTesterService', () => {
  it('Telegram getMe: OK va bot nomi', async () => {
    const { svc, calls } = make(async () =>
      json(200, { ok: true, result: { username: 'zornavo_bot' } }),
    );
    const r = await svc.test('messaging.telegram', { botName: '@zornavo_bot', botToken: TOKEN });
    expect(r).toMatchObject({ ok: true, code: 'OK', detail: '@zornavo_bot' });
    expect(calls[0].url).toContain('/getMe');
    expect(calls[0].init?.signal).toBeDefined();
  });

  it("Telegram: noto'g'ri token → AUTH_FAILED, token javobga chiqmaydi", async () => {
    const { svc } = make(async () =>
      json(401, { ok: false, description: `Unauthorized ${TOKEN}` }),
    );
    const r = await svc.test('messaging.telegram', { botName: 'x', botToken: TOKEN });
    expect(r.code).toBe('AUTH_FAILED');
    expect(JSON.stringify(r)).not.toContain('SECRET-BOT-TOKEN');
  });

  it("tarmoq xatosi (URL'da token bor) → NETWORK_ERROR, xato matni qaytmaydi", async () => {
    const { svc } = make(async (url) => {
      throw new TypeError(`fetch failed: ${url}`);
    });
    const r = await svc.test('messaging.telegram', { botName: 'x', botToken: TOKEN });
    expect(r).toMatchObject({ ok: false, code: 'NETWORK_ERROR', detail: null });
    expect(JSON.stringify(r)).not.toContain('SECRET');
  });

  it('timeout → TIMEOUT', async () => {
    const { svc } = make(async () => {
      throw Object.assign(new Error('The operation was aborted due to timeout'), {
        name: 'TimeoutError',
      });
    });
    expect((await svc.test('push.expo', { accessToken: 'expo-token-1234567890' })).code).toBe(
      'TIMEOUT',
    );
  });

  it("sozlanmagan → NOT_CONFIGURED (so'rov yuborilmaydi)", async () => {
    const { svc, calls } = make(async () => json(200, {}));
    expect((await svc.test('messaging.telegram', { botName: 'x' })).code).toBe('NOT_CONFIGURED');
    expect(calls).toHaveLength(0);
  });

  it('tekshiruvsiz integratsiya → NOT_SUPPORTED', async () => {
    const { svc } = make(async () => json(200, {}));
    expect(
      (await svc.test('sms.playmobile', { login: 'a', password: 'b', originator: 'c' })).code,
    ).toBe('NOT_SUPPORTED');
  });

  it('Eskiz login: OK / 401', async () => {
    const ok = make(async () => json(200, { data: { token: 'jwt' } }));
    expect(
      (
        await ok.svc.test('sms.eskiz', {
          email: 'a@b.uz',
          password: 'p',
          apiUrl: 'https://notify.eskiz.uz/api/',
        })
      ).code,
    ).toBe('OK');
    expect(ok.calls[0].url).toBe('https://notify.eskiz.uz/api/auth/login');
    const bad = make(async () => json(401, { message: 'Invalid credentials' }));
    expect(
      (await bad.svc.test('sms.eskiz', { email: 'a@b.uz', password: 'p', apiUrl: 'https://x.uz' }))
        .code,
    ).toBe('AUTH_FAILED');
  });

  it('OnlineGroup: kalit faqat X-API-Key sarlavhasida', async () => {
    const { svc, calls } = make(async () => json(200, { items: [] }));
    expect(
      (
        await svc.test('sms.onlinegroup', {
          apiKey: 'sk_live_abc',
          baseUrl: 'https://sms.onlinegroup.uz',
        })
      ).code,
    ).toBe('OK');
    expect(calls[0].url).not.toContain('sk_live_abc');
    expect((calls[0].init?.headers as Record<string, string>)['X-API-Key']).toBe('sk_live_abc');
  });

  it('Turnstile: invalid-input-secret → AUTH_FAILED, invalid-input-response → OK', async () => {
    const bad = make(async () =>
      json(200, { success: false, 'error-codes': ['invalid-input-secret'] }),
    );
    expect(
      (
        await bad.svc.test('security.turnstile', {
          siteKey: '0x4AAAAAAABBBBBB',
          secretKey: '0x4secret',
        })
      ).code,
    ).toBe('AUTH_FAILED');
    const ok = make(async () =>
      json(200, { success: false, 'error-codes': ['invalid-input-response'] }),
    );
    expect(
      (
        await ok.svc.test('security.turnstile', {
          siteKey: '0x4AAAAAAABBBBBB',
          secretKey: '0x4secret',
        })
      ).code,
    ).toBe('OK');
  });

  it('Apple: haqiqiy P-256 kalit OK, boshqa kalit INVALID_CONFIG', async () => {
    const { svc } = make(async () => json(200, {}));
    const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString();
    const base = { teamId: 'ABCDE12345', keyId: 'KEY1234567', serviceId: 'com.zornavo.web' };
    expect((await svc.test('auth.apple', { ...base, privateKey: ec })).code).toBe('OK');
    // `\n` bilan bir qatorga yozilgan kalit ham qabul qilinadi (env'dan ko'chirilganda).
    expect(
      (await svc.test('auth.apple', { ...base, privateKey: ec.replace(/\n/g, '\\n') })).code,
    ).toBe('OK');
    const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString();
    expect((await svc.test('auth.apple', { ...base, privateKey: rsa })).code).toBe(
      'INVALID_CONFIG',
    );
    expect((await svc.test('auth.apple', { ...base, privateKey: 'garbage' })).code).toBe(
      'INVALID_CONFIG',
    );
    expect((await svc.test('auth.apple', { ...base, teamId: 'bad', privateKey: ec })).detail).toBe(
      'teamId',
    );
  });

  it('Google client ID formati', async () => {
    const { svc } = make(async () => json(200, {}));
    expect(
      (await svc.test('auth.google', { webClientId: '123-abc.apps.googleusercontent.com' })).code,
    ).toBe('OK');
    expect((await svc.test('auth.google', { webClientId: 'nope' })).code).toBe('INVALID_CONFIG');
  });

  it('Payme/Click lokal format tekshiruvi', async () => {
    const { svc, calls } = make(async () => json(200, {}));
    expect(
      (
        await svc.test('payments.payme', {
          merchantId: '5e730e8e0b852a417aa49ceb',
          key: 'k'.repeat(20),
        })
      ).code,
    ).toBe('OK');
    expect((await svc.test('payments.payme', { merchantId: 'xx', key: 'k'.repeat(20) })).code).toBe(
      'INVALID_CONFIG',
    );
    expect(
      (
        await svc.test('payments.click', {
          serviceId: '1',
          merchantId: '2',
          merchantUserId: '3',
          secretKey: 'abcdefghij',
        })
      ).code,
    ).toBe('OK');
    expect(
      (
        await svc.test('payments.click', {
          serviceId: 'a',
          merchantId: '2',
          merchantUserId: '3',
          secretKey: 'abcdefghij',
        })
      ).code,
    ).toBe('INVALID_CONFIG');
    expect(calls).toHaveLength(0);
  });

  it('SMTP: probe natijasi va port uzatiladi', async () => {
    const seen: unknown[] = [];
    const { svc } = make(
      async () => json(200, {}),
      async (i) => {
        seen.push(i);
        return { code: 'AUTH_FAILED', detail: 'SMTP 535' };
      },
    );
    const r = await svc.test('email.smtp', {
      host: 'smtp.example.com',
      port: '587',
      user: 'u',
      password: 'p',
      from: 'Zornavo <no-reply@zornavo.com>',
    });
    expect(r).toMatchObject({ ok: false, code: 'AUTH_FAILED', detail: 'SMTP 535' });
    expect(seen[0]).toMatchObject({ host: 'smtp.example.com', port: 587 });
  });
});
