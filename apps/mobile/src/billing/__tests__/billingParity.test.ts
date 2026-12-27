import { createHttpBillingApi } from '@/billing/api';
import { createMockBillingApi } from '@/billing/mock';

const PRICE = '00000000-0000-4000-8000-000000000011';
const CARD = '00000000-0000-4000-8000-000000000501';
const mockCalls: { method: string; path: string; body?: unknown; auth?: string }[] = [];
jest.mock('@/api', () => ({
  client: {
    post: async (path: string, body: unknown, o: { auth?: string }) => {
      mockCalls.push({ method: 'POST', path, body, auth: o.auth });
      return undefined;
    },
    del: async (path: string, o: { auth?: string }) => {
      mockCalls.push({ method: 'DELETE', path, auth: o.auth });
      return undefined;
    },
    get: async () => undefined,
  },
}));

/** L25: mobil billing — promo tekshiruvi, qo'lda uzaytirish, kutilayotgan o'zgarishni bekor qilish, kartalar. */
describe('billing paritet (mobil)', () => {
  it('mock: promo, uzaytirish, kartalar', async () => {
    jest.useFakeTimers();
    const api = createMockBillingApi();
    const run = async <T>(p: Promise<T>) => {
      await jest.advanceTimersByTimeAsync(300);
      return p;
    };
    const plans = await run(api.plans());
    const price = plans.plans[0]!.prices[0]!;
    const ok = await run(api.validatePromo('ZORNAVO2027', price.id));
    expect(ok).toMatchObject({ valid: true, finalAmountMinor: price.amountMinor / 2 });
    expect((await run(api.validatePromo('NOPE', price.id))).valid).toBe(false);

    await run(api.checkout({ planPriceId: price.id, provider: 'payme', useTrial: true }, 'k'));
    const renewed = await run(api.renew('click'));
    expect(renewed.kind).toBe('activated');
    expect((await run(api.me())).subscription?.status).toBe('active');
    expect((await run(api.cancelPendingChange())).pendingChange).toBeNull();

    // Karta Octo hosted sahifasi orqali bog'lanadi (mock: darhol muvaffaqiyatli).
    const bind = await run(api.startCardBind(false));
    const card = (await run(api.cardBindStatus(bind.bindId))).method!;
    const cards = await run(api.setDefaultCard(card.id));
    expect(cards.find((c) => c.isDefault)?.id).toBe(card.id);
    await run(api.removeCard(card.id));
    expect((await run(api.me())).paymentMethods.map((c) => c.id)).not.toContain(card.id);
    jest.useRealTimers();
  });

  it('http: to‘g‘ri endpointlar va metodlar', async () => {
    const api = createHttpBillingApi();
    await api.validatePromo('ABC', PRICE);
    await api.renew('click');
    await api.cancelPendingChange();
    await api.setDefaultCard(CARD);
    await api.removeCard(CARD);
    expect(mockCalls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /billing/promo/validate',
      'POST /billing/subscription/renew',
      'DELETE /billing/subscription/pending-change',
      `POST /billing/payment-methods/${CARD}/default`,
      `DELETE /billing/payment-methods/${CARD}`,
    ]);
    expect(mockCalls[0]!.body).toEqual({ code: 'ABC', planPriceId: PRICE });
    expect(mockCalls[1]!.body).toEqual({ provider: 'click', returnTo: 'mobile' });
    expect(mockCalls.every((c) => c.auth === 'required')).toBe(true);
  });
});
