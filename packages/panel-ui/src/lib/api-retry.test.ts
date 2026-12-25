import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, setOverloadedHandler, setRetryOptionsForTests } from './api';

const overloaded = (retryAfter = '1') =>
  new Response(JSON.stringify({ statusCode: 503, code: 'OVERLOADED', message: 'busy' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json', 'Retry-After': retryAfter },
  });
const ok = () =>
  new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

describe('panel API klienti (studio/admin) — 503 OVERLOADED / 429 qayta urinish', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  const sleeps: number[] = [];
  beforeEach(() => {
    sleeps.length = 0;
    vi.stubGlobal('document', { cookie: '' });
    setRetryOptionsForTests({ sleep: async (ms) => void sleeps.push(ms), random: () => 0 });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setRetryOptionsForTests({});
    setOverloadedHandler(null);
  });

  it("GET Retry-After bo'yicha takrorlanadi va muvaffaqiyatli tugaydi", async () => {
    fetchMock = vi.fn().mockResolvedValueOnce(overloaded('3')).mockResolvedValueOnce(ok());
    vi.stubGlobal('fetch', fetchMock);
    const api = createApiClient({ baseUrl: 'https://api.test' });
    await expect(api.get('/studio/me')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([3000]);
  });

  it('3 urinishdan keyin OVERLOADED xatosi va handler chaqiriladi', async () => {
    fetchMock = vi.fn().mockImplementation(async () => overloaded('1'));
    vi.stubGlobal('fetch', fetchMock);
    const handler = vi.fn();
    setOverloadedHandler(handler);
    const api = createApiClient({ baseUrl: 'https://api.test' });
    await expect(api.get('/admin/users')).rejects.toMatchObject({
      status: 503,
      code: 'OVERLOADED',
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("idempotent bo'lmagan POST/PATCH/DELETE takrorlanmaydi", async () => {
    fetchMock = vi.fn().mockImplementation(async () => overloaded('1'));
    vi.stubGlobal('fetch', fetchMock);
    const api = createApiClient({ baseUrl: 'https://api.test' });
    await expect(api.post('/studio/releases', {})).rejects.toMatchObject({ code: 'OVERLOADED' });
    await expect(api.patch('/studio/releases/1', {})).rejects.toMatchObject({ code: 'OVERLOADED' });
    await expect(api.delete('/studio/releases/1')).rejects.toMatchObject({ code: 'OVERLOADED' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("Idempotency-Key bilan POST takrorlanadi; 429 Retry-After'siz — yo'q", async () => {
    fetchMock = vi.fn().mockResolvedValueOnce(overloaded('1')).mockResolvedValueOnce(ok());
    vi.stubGlobal('fetch', fetchMock);
    const api = createApiClient({ baseUrl: 'https://api.test' });
    await api.post('/studio/payouts', { amount: 1 }, { headers: { 'Idempotency-Key': 'k' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((fetchMock.mock.calls[1]![1] as RequestInit).headers).toMatchObject({
      'Idempotency-Key': 'k',
    });

    const f2 = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ statusCode: 429, code: 'TOO_MANY_REQUESTS', message: 'x' }), {
          status: 429,
        }),
      );
    vi.stubGlobal('fetch', f2);
    await expect(api.get('/x')).rejects.toMatchObject({ status: 429 });
    expect(f2).toHaveBeenCalledTimes(1);
  });
});
