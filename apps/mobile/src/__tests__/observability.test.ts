import {
  __resetObservability,
  initObservability,
  isObservabilityEnabled,
  mobileSentryConfig,
  mobileSentryOptions,
  reportError,
  setObservabilityUser,
} from '@/lib/observability';
import { logger } from '@/lib/logger';

const DSN = 'https://pubkey@glitchtip.zornavo.uz/9';
const UUID = 'b3c1a0d2-1111-4222-8333-444455556666';
const fakeSdk = () => ({ init: jest.fn(), setUser: jest.fn(), captureException: jest.fn() });

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => {
  __resetObservability();
  jest.restoreAllMocks();
});

describe('mobil xatolarni kuzatish', () => {
  it("DSN yo'q — SDK moduli yuklanmaydi, logger.error hech narsa yubormaydi", () => {
    const load = jest.fn();
    expect(mobileSentryConfig({ dsn: '' })).toBeNull();
    expect(initObservability('production', load, null)).toBe(false);
    expect(load).not.toHaveBeenCalled();
    expect(isObservabilityEnabled()).toBe(false);
    expect(() => {
      logger.error('x', new Error('y'));
      setObservabilityUser(UUID);
    }).not.toThrow();
  });

  it("jarayon muhitida DSN yo'q (standart) — o'chiq", () => {
    expect(mobileSentryConfig(undefined, 'production')).toBeNull();
  });

  it("DSN bor — init: PII, skrinshot, view hierarchy, HTTP xato tafsilotlari o'chiq; muhit appEnv dan", () => {
    const sdk = fakeSdk();
    const cfg = mobileSentryConfig({ dsn: DSN, release: 'mobile@0.1.0' }, 'preview');
    expect(initObservability('preview', () => sdk as never, cfg)).toBe(true);
    expect(sdk.init.mock.calls[0][0]).toMatchObject({
      dsn: DSN,
      environment: 'preview',
      release: 'mobile@0.1.0',
      sendDefaultPii: false,
      attachScreenshot: false,
      attachViewHierarchy: false,
      reportAccessibilityIdentifier: false,
      enableCaptureFailedRequests: false,
    });
  });

  it('logger.error → captureException, xabar tozalangan; user — faqat UUID', () => {
    const sdk = fakeSdk();
    initObservability('production', () => sdk as never, mobileSentryConfig({ dsn: DSN }));
    const err = new Error('boom');
    logger.error('login failed for +998 90 123 45 67', err);
    expect(sdk.captureException).toHaveBeenCalledWith(err, {
      extra: { message: 'login failed for [phone]' },
    });
    reportError('otp 998901234567 rejected');
    expect(sdk.captureException.mock.calls[1][0]).toBeInstanceOf(Error);
    expect(sdk.captureException.mock.calls[1][0].message).toBe('otp [number] rejected');
    setObservabilityUser(UUID);
    expect(sdk.setUser).toHaveBeenLastCalledWith({ id: UUID });
    setObservabilityUser('+998901234567');
    expect(sdk.setUser).toHaveBeenLastCalledWith(null);
  });

  it('SDK yuklashda xato — ilova yiqilmaydi', () => {
    expect(
      initObservability(
        'production',
        () => {
          throw new Error('native module missing');
        },
        mobileSentryConfig({ dsn: DSN }),
      ),
    ).toBe(false);
  });

  it("beforeSend: telefon, email, token, IP, so'rov tanasi olib tashlanadi", () => {
    const o = mobileSentryOptions({
      dsn: DSN,
      environment: 'test',
      release: undefined,
      sampleRate: 1,
      tracesSampleRate: 0,
    });
    const out = o.beforeSend({
      user: { id: UUID, ip_address: '{{auto}}', email: 'a@b.uz' },
      message: 'refresh token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlLXNpZw failed',
      request: {
        url: 'https://api.zornavo.com/auth/otp/verify',
        data: { phone: '+998901234567', code: '123456' },
        headers: { Authorization: 'Bearer secret-token' },
      },
      breadcrumbs: [
        {
          category: 'xhr',
          data: {
            url: 'https://cdn.zornavo.com/a.m3u8?exp=1&sig=SIGNATURE',
            method: 'GET',
            status_code: 403,
          },
        },
      ],
      contexts: { device: { name: 'Alining iPhone' }, geo: { city: 'Toshkent' } },
    });
    const json = JSON.stringify(out);
    for (const leak of [
      'a@b.uz',
      'eyJhbGci',
      '998901234567',
      '123456',
      'secret-token',
      'SIGNATURE',
      'Toshkent',
      '{{auto}}',
    ])
      expect(json).not.toContain(leak);
    expect(out.user).toEqual({ id: UUID });
  });
});
