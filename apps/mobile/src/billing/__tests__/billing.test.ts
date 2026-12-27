import { extractInviteToken } from '@/billing/api';
import { formatDate, formatMoney } from '@/billing/format';
import en from '@/billing/locales/en';
import ru from '@/billing/locales/ru';
import uzCyrl from '@/billing/locales/uz-Cyrl';
import uzLatn from '@/billing/locales/uz-Latn';

const keys = (o: object, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null ? keys(v, `${p}${k}.`) : [`${p}${k}`],
  );
// Ko'plik shakllari (_one/_few/_many/_other) tilga qarab farq qiladi — asosiy kalit bo'yicha solishtiramiz.
const baseKeys = (o: object) =>
  [...new Set(keys(o).map((k) => k.replace(/_(zero|one|two|few|many|other)$/, '')))].sort();

describe('billing (mobil)', () => {
  it.each([
    ['uz-Cyrl', uzCyrl],
    ['ru', ru],
    ['en', en],
  ])('%s: barcha kalitlar mavjud', (_n, loc) => {
    expect(baseKeys(loc)).toEqual(baseKeys(uzLatn));
  });

  it('pul va sana formatlari', () => {
    expect(formatMoney(2_500_000, 'uz-Latn')).toBe('25\u00a0000');
    expect(formatMoney(2_500_050, 'en')).toBe('25,000.50');
    expect(formatDate('2027-01-08T20:00:00.000Z')).toBe('09.01.2027');
  });

  it('taklif tokenini havoladan ajratadi', () => {
    const tok = 'A'.repeat(43);
    expect(extractInviteToken(`https://zornavo.com/premium/invite?token=${tok}`)).toBe(tok);
    expect(extractInviteToken(tok)).toBe(tok);
    expect(extractInviteToken('https://evil.example/?x=1')).toBeNull();
  });
});

describe('billing mock (mobil): promo, tarif almashtirish, karta biriktirish', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createMockBillingApi } = require('@/billing/mock') as typeof import('@/billing/mock');

  it("promo tekshiruvi, downgrade rejalashtiriladi va bekor qilinadi, karta qo'shiladi/o'chiriladi", async () => {
    const api = createMockBillingApi();
    const plans = await api.plans();
    const ind = plans.plans[0]!.prices[0]!;
    expect(await api.validatePromo('ZORNAVO2027', ind.id)).toMatchObject({
      valid: true,
      finalAmountMinor: ind.amountMinor / 2,
    });
    expect((await api.validatePromo('NOPE', ind.id)).valid).toBe(false);

    await api.checkout(
      { planPriceId: plans.plans[2]!.prices[0]!.id, provider: 'payme', useTrial: true },
      'k',
    );
    const r = await api.change(ind.id, 'payme');
    expect(r.kind).toBe('scheduled');
    expect((await api.me()).subscription?.pendingChange?.planPriceId).toBe(ind.id);
    expect((await api.cancelPendingChange()).pendingChange).toBeNull();

    const bind = await api.startCardBind(true);
    expect(bind.bindId).toMatch(/^[A-Za-z0-9_-]{32}$/);
    const st = await api.cardBindStatus(bind.bindId);
    expect(st).toMatchObject({ status: 'succeeded', method: { last4: '1234', provider: 'card' } });
    expect((await api.me()).paymentMethods).toHaveLength(1);
    await api.removeCard(st.method!.id);
    expect((await api.me()).paymentMethods).toHaveLength(0);

    const p1 = await api.payments();
    expect(p1.items).toHaveLength(2);
    expect(p1.items[0]!.receiptUrl).toMatch(/^https:\/\//);
    const p2 = await api.payments(p1.nextCursor);
    expect(p2.items).toHaveLength(2);
    expect(p2.nextCursor).toBeNull();
  });
});
