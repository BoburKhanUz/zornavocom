import { createApiClient, type Transport, type TransportResponse } from '@/api/client';
import { createMemoryTokenStore } from '@/auth/tokenStore';
import { apiErrorText } from '@/i18n';

const overloaded = (retryAfter: string | null = '1'): TransportResponse => ({
  status: 503,
  body: { statusCode: 503, code: 'OVERLOADED', message: 'busy' },
  retryAfter,
});

function setup(responses: TransportResponse[]) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const transport: Transport = async ({ method, path, body }) => {
    calls.push({ method, path, body });
    return responses.length > 1 ? responses.shift()! : responses[0]!;
  };
  const sleeps: number[] = [];
  const onOverloaded = jest.fn();
  const client = createApiClient({
    transport,
    tokenStore: createMemoryTokenStore(),
    onOverloaded,
    retry: { sleep: async (ms) => void sleeps.push(ms), random: () => 0 },
  });
  return { client, calls, sleeps, onOverloaded };
}

describe('mobil API klienti — 503 OVERLOADED / 429 qayta urinish', () => {
  it("GET: Retry-After bo'yicha kutib qayta so'raydi", async () => {
    const { client, calls, sleeps } = setup([overloaded('2'), { status: 200, body: { ok: true } }]);
    await expect(client.get('/home')).resolves.toEqual({ ok: true });
    expect(calls).toHaveLength(2);
    expect(sleeps).toEqual([2000]);
  });

  it('GET: 3 urinishdan keyin OVERLOADED xatosi va onOverloaded', async () => {
    const { client, calls, onOverloaded } = setup([overloaded('1')]);
    await expect(client.get('/home')).rejects.toMatchObject({
      statusCode: 503,
      code: 'OVERLOADED',
    });
    expect(calls).toHaveLength(3);
    expect(onOverloaded).toHaveBeenCalledWith(
      expect.objectContaining({ attempts: 3, nonIdempotent: false }),
    );
  });

  it("429 Retry-After'siz qayta urinilmaydi; Retry-After 30 s — byudjetdan oshadi, darhol taslim", async () => {
    const a = setup([
      { status: 429, body: { statusCode: 429, code: 'TOO_MANY_REQUESTS', message: 'x' } },
    ]);
    await expect(a.client.get('/search')).rejects.toMatchObject({ statusCode: 429 });
    expect(a.calls).toHaveLength(1);
    const b = setup([
      {
        status: 429,
        body: { statusCode: 429, code: 'TOO_MANY_REQUESTS', message: 'x' },
        retryAfter: '30',
      },
    ]);
    await expect(b.client.get('/search')).rejects.toMatchObject({ statusCode: 429 });
    expect(b.calls).toHaveLength(1);
    expect(b.sleeps).toEqual([]);
  });

  it("idempotent bo'lmagan POST hech qachon takrorlanmaydi", async () => {
    const { client, calls, onOverloaded } = setup([overloaded('1')]);
    await expect(client.post('/playlists', { title: 'x' })).rejects.toMatchObject({
      code: 'OVERLOADED',
    });
    expect(calls).toHaveLength(1);
    expect(onOverloaded).toHaveBeenCalledWith(expect.objectContaining({ nonIdempotent: true }));
  });

  it('Idempotency-Key yoki idempotent: true (plays clientEventId) bilan POST takrorlanadi', async () => {
    const a = setup([overloaded('1'), { status: 201, body: { id: 'p' } }]);
    await a.client.post('/billing/checkout', {}, { headers: { 'Idempotency-Key': 'k1' } });
    expect(a.calls).toHaveLength(2);
    const b = setup([overloaded('1'), { status: 204, body: null }]);
    await b.client.post('/plays', { clientEventId: 'e1' }, { idempotent: true });
    expect(b.calls).toHaveLength(2);
    expect(b.calls[1]!.body).toEqual({ clientEventId: 'e1' });
  });

  it("OVERLOADED matni i18n lug'atida bor", () => {
    expect(apiErrorText('OVERLOADED')).toBeTruthy();
  });
});
