import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  __resetClientObservability,
  clientSentryConfig,
  initClientObservability,
  reportClientError,
  sentryBaseOptions,
  sentryConnectSrc,
  serverSentryConfig,
  setObservabilityUser,
} from './observability';
import {
  __resetServerObservability,
  captureServerRequestError,
  initServerObservability,
} from './observability-server';

const DSN = 'https://pubkey@glitchtip.zornavo.uz/7';
const UUID = 'b3c1a0d2-1111-4222-8333-444455556666';

function fakeSdk() {
  return {
    init: vi.fn(),
    setUser: vi.fn(),
    captureException: vi.fn(),
    captureRequestError: vi.fn(),
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  __resetClientObservability();
  __resetServerObservability();
});

describe("xatolarni kuzatish — DSN yo'q", () => {
  it('brauzer: SDK yuklanmaydi, hech narsa yuborilmaydi', async () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', '');
    const load = vi.fn();
    expect(clientSentryConfig()).toBeNull();
    await expect(initClientObservability(load)).resolves.toBeNull();
    expect(load).not.toHaveBeenCalled();
    expect(() => {
      setObservabilityUser(UUID);
      reportClientError(new Error('x'));
    }).not.toThrow();
    expect(sentryConnectSrc()).toBeNull();
  });

  it('server: SDK ishga tushmaydi, onRequestError — no-op', async () => {
    const load = vi.fn();
    await expect(initServerObservability({ NODE_ENV: 'production' }, load)).resolves.toBe(false);
    expect(load).not.toHaveBeenCalled();
    expect(() =>
      captureServerRequestError(new Error('x'), { path: '/', method: 'GET', headers: {} }, {
        routerKind: 'App Router',
        routePath: '/',
        routeType: 'render',
      } as never),
    ).not.toThrow();
  });

  it("noto'g'ri DSN — o'chiq", () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'glitchtip');
    expect(clientSentryConfig()).toBeNull();
    expect(serverSentryConfig({ SENTRY_DSN: 'nope' })).toBeNull();
  });
});

describe('xatolarni kuzatish — DSN bor', () => {
  it("brauzer: PII o'chiq, muhit/release/namuna env'dan; user — faqat UUID", async () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', DSN);
    vi.stubEnv('NEXT_PUBLIC_SENTRY_ENVIRONMENT', 'staging');
    vi.stubEnv('NEXT_PUBLIC_SENTRY_RELEASE', 'web@1.0.0');
    vi.stubEnv('NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE', '0.2');
    const sdk = fakeSdk();
    setObservabilityUser('+998901234567'); // telefon "id" sifatida — rad etiladi
    await initClientObservability(async () => sdk as never);
    expect(sdk.init).toHaveBeenCalledTimes(1);
    expect(sdk.init.mock.calls[0]![0]).toMatchObject({
      dsn: DSN,
      environment: 'staging',
      release: 'web@1.0.0',
      tracesSampleRate: 0.2,
      sampleRate: 1,
    });
    expect(sdk.init.mock.calls[0]![0].dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpBodies: [],
      urlQueryParams: false,
    });
    expect(sdk.setUser).toHaveBeenLastCalledWith(null);
    setObservabilityUser(UUID);
    await Promise.resolve();
    await Promise.resolve();
    expect(sdk.setUser).toHaveBeenLastCalledWith({ id: UUID });
    const err = new Error('render');
    reportClientError(err);
    await Promise.resolve();
    await Promise.resolve();
    expect(sdk.captureException).toHaveBeenCalledWith(err);
    expect(sentryConnectSrc()).toBe('https://glitchtip.zornavo.uz');
  });

  it('server: SENTRY_DSN ustun, init bir marta, onRequestError yuboriladi', async () => {
    const sdk = fakeSdk();
    await expect(
      initServerObservability(
        { SENTRY_DSN: DSN, NEXT_PUBLIC_SENTRY_DSN: 'https://other@x.uz/1', NODE_ENV: 'production' },
        async () => sdk as never,
      ),
    ).resolves.toBe(true);
    expect(sdk.init.mock.calls[0]![0]).toMatchObject({
      dsn: DSN,
      environment: 'production',
      dataCollection: { userInfo: false, cookies: false },
    });
    captureServerRequestError(
      new Error('x'),
      { path: '/', method: 'GET', headers: {} },
      {} as never,
    );
    expect(sdk.captureRequestError).toHaveBeenCalledTimes(1);
  });

  it("beforeSend: telefon, email, token, cookie/Authorization, so'rov tanasi va IP olib tashlanadi", () => {
    const o = sentryBaseOptions({
      dsn: DSN,
      environment: 'test',
      release: undefined,
      sampleRate: 1,
      tracesSampleRate: 0,
    });
    const out = o.beforeSend({
      message: 'Login failed for +998 90 123 45 67 / user@mail.uz',
      user: { id: UUID, email: 'user@mail.uz', ip_address: '91.212.10.4', username: 'ali' },
      request: {
        url: 'https://zornavo.com/reset-password?token=abcdef123',
        headers: {
          Cookie: 'zv_at=x',
          Authorization: 'Bearer abcdefgh',
          'User-Agent': 'Firefox',
          Referer: 'https://zornavo.com/?phone=998901234567',
        },
        data: { password: 'p' },
        cookies: { zv_at: 'x' },
      },
      breadcrumbs: [
        {
          category: 'fetch',
          data: {
            url: 'https://api.zornavo.com/auth/otp?phone=998901234567',
            method: 'POST',
            status_code: 500,
          },
        },
        {
          category: 'console',
          message: 'token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlLXNpZw',
        },
      ],
      extra: { phone: '+998901234567', ok: 1 },
    });
    const json = JSON.stringify(out);
    for (const leak of [
      '998901234567',
      '+998 90 123 45 67',
      'user@mail.uz',
      '91.212.10.4',
      'zv_at',
      'abcdefgh',
      'abcdef123',
      '"password"',
      'eyJhbGci',
      'ali',
    ]) {
      expect(json).not.toContain(leak);
    }
    expect(out.user).toEqual({ id: UUID });
    expect(out.request).toEqual({
      url: 'https://zornavo.com/reset-password?token=[redacted]',
      headers: { 'User-Agent': 'Firefox' },
    });
    expect(out.breadcrumbs[0]!.data).toEqual({
      url: 'https://api.zornavo.com/auth/otp?phone=[redacted]',
      method: 'POST',
      status_code: 500,
    });
    expect(out.extra).toEqual({ phone: '[redacted]', ok: 1 });
  });
});
