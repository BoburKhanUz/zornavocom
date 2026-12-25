import { scrubEvent } from '@zornavo/shared';
import {
  __setSentryEnabledForTests,
  buildSentryOptions,
  initSentry,
  isSentryEnabled,
  reportException,
  sentryConfigFromEnv,
} from './sentry';

describe('API Sentry sozlamasi', () => {
  afterEach(() => __setSentryEnabledForTests(false));

  it("DSN bo'sh — SDK ishga tushmaydi (no-op), reportException hech narsa yubormaydi", () => {
    const init = jest.fn();
    expect(initSentry('api', { NODE_ENV: 'production', SENTRY_DSN: '' }, init)).toBe(false);
    expect(init).not.toHaveBeenCalled();
    expect(isSentryEnabled()).toBe(false);
    const capture = jest.fn();
    reportException(new Error('x'), {}, capture as never);
    expect(capture).not.toHaveBeenCalled();
  });

  it("noto'g'ri DSN — o'chiq (ilova yiqilmaydi)", () => {
    const init = jest.fn();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(initSentry('api', { SENTRY_DSN: 'not a dsn' }, init)).toBe(false);
    expect(init).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("DSN bor — PII o'chiq, namuna stavkalari va muhit env'dan", () => {
    const init = jest.fn();
    const env = {
      NODE_ENV: 'production',
      SENTRY_DSN: 'https://pub@glitchtip.example.uz/4',
      SENTRY_RELEASE: 'api@1.2.3',
      SENTRY_SAMPLE_RATE: '0.5',
      SENTRY_TRACES_SAMPLE_RATE: '7',
    };
    expect(initSentry('api', env, init)).toBe(true);
    const o = init.mock.calls[0][0];
    expect(o).toMatchObject({
      dsn: env.SENTRY_DSN,
      environment: 'production',
      release: 'api@1.2.3',
      sampleRate: 0.5,
      tracesSampleRate: 1,
    });
    expect(o.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      queues: false,
      databaseQueryData: false,
    });
    expect(
      sentryConfigFromEnv({ SENTRY_DSN: env.SENTRY_DSN, SENTRY_ENVIRONMENT: 'staging' })
        ?.environment,
    ).toBe('staging');
  });

  it("tracing o'chiq — OpenTelemetry o'rnatilmaydi, minimal integratsiyalar", () => {
    const o = buildSentryOptions(
      {
        dsn: 'https://k@h.uz/1',
        environment: 'test',
        release: undefined,
        sampleRate: 1,
        tracesSampleRate: 0,
      },
      'api',
    );
    expect(o.enableRuntimeChannelInjection).toBe(false);
    expect(o.defaultIntegrations).toBe(false);
    expect(Array.isArray(o.integrations) && o.integrations.length).toBeGreaterThan(0);
  });

  it("beforeSend: telefon, email, token, sarlavhalar, so'rov tanasi va IP olib tashlanadi; user — faqat id", () => {
    const o = buildSentryOptions(
      {
        dsn: 'https://k@h.uz/1',
        environment: 'test',
        release: undefined,
        sampleRate: 1,
        tracesSampleRate: 0,
      },
      'api',
    );
    const event = {
      message: 'OTP +998 90 123 45 67 ga yuborilmadi (ali@mail.uz)',
      user: {
        id: 'b3c1a0d2-1111-4222-8333-444455556666',
        phone: '+998901234567',
        email: 'ali@mail.uz',
        ip_address: '10.1.2.3',
      },
      request: {
        method: 'POST',
        url: 'https://api.zornavo.com/auth/otp/verify?token=abc123',
        headers: {
          authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlLXNpZw',
          cookie: 'zv_rt=secret',
          'user-agent': 'okhttp',
          'x-forwarded-for': '1.2.3.4',
        },
        data: '{"phone":"+998901234567","code":"123456"}',
        cookies: { zv_rt: 'secret' },
        env: { REMOTE_ADDR: '1.2.3.4' },
      },
      exception: {
        values: [
          {
            type: 'Error',
            value: 'DB failed for 998901234567 from 192.168.0.7',
            stacktrace: { frames: [{ filename: 'a.js', vars: { password: 'x' } }] },
          },
        ],
      },
      extra: { requestId: 'req-1', body: { password: 'p' }, note: 'karta 8600123412341234' },
      breadcrumbs: [
        {
          category: 'http',
          message: 'GET https://x.uz/?sig=abc',
          data: { url: 'https://x.uz/?sig=abc', method: 'GET', request_body: 'x' },
        },
      ],
    };
    const out = (o.beforeSend as unknown as (e: unknown, h: unknown) => typeof event)(event, {});
    const json = JSON.stringify(out);
    for (const leak of [
      '998901234567',
      '+998 90 123 45 67',
      'ali@mail.uz',
      'eyJhbGci',
      'zv_rt',
      '1.2.3.4',
      '10.1.2.3',
      '192.168.0.7',
      '8600123412341234',
      'abc123',
      '"password":"p"',
      'sig=abc',
    ]) {
      expect(json).not.toContain(leak);
    }
    expect(out.user).toEqual({ id: 'b3c1a0d2-1111-4222-8333-444455556666' });
    expect(out.request).toEqual({
      method: 'POST',
      url: 'https://api.zornavo.com/auth/otp/verify?token=[redacted]',
      headers: { 'user-agent': 'okhttp' },
    });
    expect(out.extra.requestId).toBe('req-1');
    expect(out.exception.values[0]!.stacktrace.frames[0]).toEqual({ filename: 'a.js' });
    expect(scrubEvent(null)).toBeNull();
  });

  it('reportException: faqat ichki user id va teglar; telefon kabi id rad etiladi', () => {
    __setSentryEnabledForTests(true);
    const capture = jest.fn();
    const err = new Error('boom');
    reportException(
      err,
      {
        userId: 'b3c1a0d2-1111-4222-8333-444455556666',
        tags: { route: '/x', status: 500, skip: undefined },
      },
      capture as never,
    );
    expect(capture).toHaveBeenCalledWith(err, {
      user: { id: 'b3c1a0d2-1111-4222-8333-444455556666' },
      tags: { route: '/x', status: 500 },
      extra: undefined,
    });
    capture.mockClear();
    reportException(err, { userId: '+998901234567' }, capture as never);
    expect(capture.mock.calls[0][1].user).toBeUndefined();
  });
});
