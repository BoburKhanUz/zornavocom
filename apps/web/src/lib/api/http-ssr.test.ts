import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpApi } from './http';

afterEach(() => vi.unstubAllGlobals());

describe('server render klienti', () => {
  it('tilni aniq yuboradi, 401 da refresh qilmaydi va qayta urinmaydi', async () => {
    const calls: Array<[string, RequestInit]> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push([url, init]);
        return new Response(
          JSON.stringify({ statusCode: 401, code: 'UNAUTHORIZED', message: 'x' }),
          { status: 401 },
        );
      }),
    );
    const api = createHttpApi('http://api.test', { ssr: { locale: 'ru' } });
    await expect(api.genres()).rejects.toMatchObject({ statusCode: 401 });
    expect(calls).toHaveLength(1);
    expect((calls[0]![1].headers as Record<string, string>)['Accept-Language']).toBe('ru');
    expect(calls[0]![1].signal).toBeInstanceOf(AbortSignal);
  });
});
