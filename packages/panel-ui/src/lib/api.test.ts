import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_COOKIES, AUTH_HEADERS, AUTH_TRANSPORT_COOKIE } from '@zornavo/shared';
import { createApiClient, setStepUpHandler } from './api';

type Call = { url: string; init: RequestInit };

function jsonResponse(status: number, body: unknown) {
  return new Response(body === undefined ? '' : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('panel API klienti — auth kelishuvi', () => {
  let calls: Call[];
  let responses: Response[];

  beforeEach(() => {
    calls = [];
    responses = [];
    vi.stubGlobal('document', { cookie: `${AUTH_COOKIES.csrf}=csrf123; other=1` });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init: RequestInit) => {
        calls.push({ url: String(url), init });
        return responses.shift() ?? jsonResponse(200, { ok: true });
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setStepUpHandler(null);
  });

  const headersOf = (i: number) => calls[i]!.init.headers as Record<string, string>;

  it("har bir so'rovda X-Auth-Transport: cookie, mutatsiyada CSRF; step-up sarlavhasi yo'q", async () => {
    const api = createApiClient({ baseUrl: 'https://api.test' });
    await api.get('/me');
    await api.post('/auth/email/login', { email: 'a@b.uz', password: 'x', captchaToken: 'cf' });
    expect(headersOf(0)[AUTH_HEADERS.transport]).toBe(AUTH_TRANSPORT_COOKIE);
    expect(headersOf(0)[AUTH_HEADERS.csrf]).toBeUndefined();
    expect(headersOf(1)[AUTH_HEADERS.transport]).toBe(AUTH_TRANSPORT_COOKIE);
    expect(headersOf(1)[AUTH_HEADERS.csrf]).toBe('csrf123');
    for (const c of calls) {
      expect(c.init.credentials).toBe('include');
      const names = Object.keys(c.init.headers as object).map((h) => h.toLowerCase());
      expect(names).not.toContain('x-step-up-token');
      expect(names).not.toContain('x-turnstile-token');
      expect(names).not.toContain('authorization');
    }
    expect(JSON.parse(String(calls[1]!.init.body))).toMatchObject({ captchaToken: 'cf' });
  });

  it("CSRF cookie o'qilmasa — auth javobidagi csrfToken (sessiyaga bog'langan, klient yaratmaydi)", async () => {
    vi.stubGlobal('document', { cookie: 'other=1' });
    const c = createApiClient({ baseUrl: 'https://api.test' });
    responses.push(jsonResponse(200, { csrfToken: 'from-server' }));
    await c.post('/auth/email/login', { email: 'a@b.uz', password: 'x' });
    await c.post('/admin/x', {});
    expect(headersOf(1)[AUTH_HEADERS.csrf]).toBe('from-server');
  });

  it('refresh ham transport va CSRF sarlavhalari bilan', async () => {
    responses.push(
      jsonResponse(401, { statusCode: 401, code: 'UNAUTHORIZED', message: 'x' }),
      jsonResponse(200, {}),
      jsonResponse(200, { id: 1 }),
    );
    const api = createApiClient({ baseUrl: 'https://api.test' });
    await expect(api.get('/me')).resolves.toEqual({ id: 1 });
    expect(calls[1]!.url).toBe('https://api.test/auth/refresh');
    expect(headersOf(1)[AUTH_HEADERS.transport]).toBe(AUTH_TRANSPORT_COOKIE);
    expect(headersOf(1)[AUTH_HEADERS.csrf]).toBe('csrf123');
  });

  it('refresh: server javob bermasa (deploy payti) chiqarib yuborilmaydi, rad etilsa — chiqariladi', async () => {
    const onUnauthorized = vi.fn();
    const api = createApiClient({ baseUrl: 'https://api.test', onUnauthorized });
    const unauthorized = () =>
      jsonResponse(401, { statusCode: 401, code: 'UNAUTHORIZED', message: 'x' });
    responses.push(unauthorized(), jsonResponse(502, {}));
    await expect(api.get('/me')).rejects.toMatchObject({ status: 503 });
    expect(onUnauthorized).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 1));
    responses.push(unauthorized(), unauthorized());
    await expect(api.get('/me')).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("403 STEP_UP_REQUIRED: handler chaqiriladi va so'rov bir marta takrorlanadi", async () => {
    responses.push(
      jsonResponse(403, { statusCode: 403, code: 'STEP_UP_REQUIRED', message: 'x' }),
      jsonResponse(200, { saved: true }),
    );
    const handler = vi.fn(async () => true);
    setStepUpHandler(handler);
    const api = createApiClient({ baseUrl: 'https://api.test' });
    await expect(api.put('/studio/payout/bank', { iban: '1' })).resolves.toEqual({ saved: true });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.init.method).toBe('PUT');
  });

  it("step-up bekor qilinsa xato qaytadi, cheksiz takror yo'q", async () => {
    responses.push(
      jsonResponse(403, { statusCode: 403, code: 'STEP_UP_REQUIRED', message: 'x' }),
      jsonResponse(403, { statusCode: 403, code: 'STEP_UP_REQUIRED', message: 'x' }),
    );
    setStepUpHandler(async () => false);
    const api = createApiClient({ baseUrl: 'https://api.test' });
    await expect(api.post('/admin/actions/x', {})).rejects.toMatchObject({
      code: 'STEP_UP_REQUIRED',
    });
    expect(calls).toHaveLength(1);
  });

  it("tasdiqdan keyin ham 403 bo'lsa — bir martadan ortiq so'ralmaydi", async () => {
    responses.push(
      jsonResponse(403, { statusCode: 403, code: 'STEP_UP_REQUIRED', message: 'x' }),
      jsonResponse(403, { statusCode: 403, code: 'STEP_UP_REQUIRED', message: 'x' }),
    );
    const handler = vi.fn(async () => true);
    setStepUpHandler(handler);
    const api = createApiClient({ baseUrl: 'https://api.test' });
    await expect(api.post('/admin/actions/x', {})).rejects.toMatchObject({
      code: 'STEP_UP_REQUIRED',
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
  });
});
