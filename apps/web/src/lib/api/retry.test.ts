import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeRetryDelayMs,
  isIdempotentRequest,
  isRetryableSignal,
  parseRetryAfterMs,
  runWithRetry,
} from '@zornavo/shared';
import { createHttpApi } from './http';
import { onOverloaded, setRetryOptionsForTests } from './retry';

const overloaded = (retryAfter = '1') =>
  new Response(JSON.stringify({ statusCode: 503, code: 'OVERLOADED', message: 'busy' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json', 'Retry-After': retryAfter },
  });
const ok = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

describe('umumiy qayta urinish siyosati (@zornavo/shared http-retry)', () => {
  it('kodli 429 (kvota, masalan SKIP_LIMIT_REACHED) qayta yuborilmaydi va "server band" deb hisoblanmaydi', async () => {
    expect(isRetryableSignal({ status: 429, code: 'SKIP_LIMIT_REACHED', retryAfter: '3600' })).toBe(
      false,
    );
    expect(isRetryableSignal({ status: 429, code: 'TOO_MANY_REQUESTS', retryAfter: '2' })).toBe(
      true,
    );
    expect(isRetryableSignal({ status: 429, code: null, retryAfter: '2' })).toBe(true);
    const giveUp = vi.fn();
    let n = 0;
    await runWithRetry(
      async () => ++n,
      () => ({ status: 429, code: 'SKIP_LIMIT_REACHED', retryAfter: '3600' }),
      { method: 'GET', sleep: async () => undefined, onGiveUp: giveUp },
    );
    expect(n).toBe(1);
    expect(giveUp).not.toHaveBeenCalled();
  });
  it('Retry-After: soniya va HTTP sana', () => {
    expect(parseRetryAfterMs('7')).toBe(7000);
    expect(parseRetryAfterMs(new Date(10_000).toUTCString(), 4_000)).toBe(6000);
    expect(parseRetryAfterMs('abc')).toBeNull();
    expect(parseRetryAfterMs(null)).toBeNull();
  });
  it('idempotentlik: GET/HEAD, Idempotency-Key yoki aniq bayroq', () => {
    expect(isIdempotentRequest('GET')).toBe(true);
    expect(isIdempotentRequest('HEAD')).toBe(true);
    expect(isIdempotentRequest('POST')).toBe(false);
    expect(isIdempotentRequest('POST', { 'idempotency-key': 'k' })).toBe(true);
    expect(isIdempotentRequest('POST', {}, true)).toBe(true);
    expect(isIdempotentRequest('DELETE')).toBe(false);
  });
  it("kutish Retry-After dan kam emas, jitter qo'shiladi", () => {
    expect(computeRetryDelayMs(1, 3000, { random: () => 0 })).toBe(3000);
    expect(computeRetryDelayMs(1, 3000, { random: () => 0.5, maxJitterMs: 400 })).toBe(3200);
    expect(computeRetryDelayMs(3, null, { random: () => 0, baseDelayMs: 500 })).toBe(2000);
  });
  it("jami kutish ~10 s dan oshsa darhol taslim bo'ladi", async () => {
    const sleeps: number[] = [];
    const giveUp = vi.fn();
    let n = 0;
    const res = await runWithRetry(
      async () => ++n,
      () => ({ status: 503, code: 'OVERLOADED', retryAfter: '6' }),
      {
        method: 'GET',
        sleep: async (ms) => void sleeps.push(ms),
        random: () => 0,
        onGiveUp: giveUp,
      },
    );
    expect(res).toBe(2); // 6 s kutildi, ikkinchi 6 s byudjetdan oshadi
    expect(sleeps).toEqual([6000]);
    expect(giveUp).toHaveBeenCalledWith(
      expect.objectContaining({ status: 503, code: 'OVERLOADED', attempts: 2 }),
    );
  });
  it("429 faqat Retry-After bo'lsa takrorlanadi", async () => {
    let n = 0;
    await runWithRetry(
      async () => ++n,
      () => ({ status: 429, code: 'TOO_MANY_REQUESTS', retryAfter: null }),
      { method: 'GET', sleep: async () => {} },
    );
    expect(n).toBe(1);
    n = 0;
    await runWithRetry(
      async () => ++n,
      () => ({ status: 429, code: 'TOO_MANY_REQUESTS', retryAfter: '1' }),
      { method: 'GET', sleep: async () => {} },
    );
    expect(n).toBe(3);
  });
});

describe('web HTTP klienti — 503 OVERLOADED / 429 qayta urinish', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  const sleeps: number[] = [];
  beforeEach(() => {
    sleeps.length = 0;
    setRetryOptionsForTests({ sleep: async (ms) => void sleeps.push(ms), random: () => 0 });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setRetryOptionsForTests({});
  });

  it("GET: 503 dan keyin Retry-After kutib qayta so'raydi va muvaffaqiyatli qaytaradi", async () => {
    fetchMock = vi
      .fn()
      .mockResolvedValueOnce(overloaded('2'))
      .mockResolvedValueOnce(ok({ items: [], nextCursor: null }));
    vi.stubGlobal('fetch', fetchMock);
    const api = createHttpApi('https://api.test');
    await expect(api.genres()).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([2000]);
  });

  it('GET: 3 urinishdan keyin taslim — OVERLOADED xatosi va tinglovchi xabardor qilinadi', async () => {
    fetchMock = vi.fn().mockImplementation(async () => overloaded('1'));
    vi.stubGlobal('fetch', fetchMock);
    const seen = vi.fn();
    const off = onOverloaded(seen);
    const api = createHttpApi('https://api.test');
    await expect(api.genres()).rejects.toMatchObject({ statusCode: 503, code: 'OVERLOADED' });
    off();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([1000, 1000]);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('POST (idempotent emas) hech qachon avtomatik takrorlanmaydi', async () => {
    fetchMock = vi.fn().mockImplementation(async () => overloaded('1'));
    vi.stubGlobal('fetch', fetchMock);
    const api = createHttpApi('https://api.test');
    await expect(api.library.createPlaylist({ title: 'x' } as never)).rejects.toMatchObject({
      code: 'OVERLOADED',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
  });

  it('POST /plays (clientEventId) idempotent — bir xil kalit bilan takrorlanadi', async () => {
    fetchMock = vi
      .fn()
      .mockResolvedValueOnce(overloaded('1'))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    const api = createHttpApi('https://api.test');
    await api.library.recordPlay({ trackId: 't1', durationMs: 31000, source: 'album' } as never);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const b1 = JSON.parse(String(fetchMock.mock.calls[0]![1].body));
    const b2 = JSON.parse(String(fetchMock.mock.calls[1]![1].body));
    expect(b1.clientEventId).toBeTruthy();
    expect(b2.clientEventId).toBe(b1.clientEventId);
  });
});
