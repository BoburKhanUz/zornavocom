import { BillingConfig } from './billing.config';
import { prorate, sumToTiyin, tiyinToSum } from './core/money';
import { newOrderRef, ORDER_REF_RE } from './core/order-ref';
import { addPeriod, splitByTashkentMonths } from './core/periods';
import { brandOf } from './payment-methods.service';
import { PAYME_ERRORS, PaymeError } from './providers/payme/payme.errors';
import { scrubPayload } from './webhooks/payment-event.store';

describe('billing core', () => {
  it("so'm ↔ tiyin", () => {
    expect(sumToTiyin('25000')).toBe(2_500_000n);
    expect(sumToTiyin('25000.5')).toBe(2_500_050n);
    expect(sumToTiyin('25000.05')).toBe(2_500_005n);
    expect(sumToTiyin(1000)).toBe(100_000n);
    expect(sumToTiyin('1.005')).toBeNull();
    expect(sumToTiyin('-1')).toBeNull();
    expect(sumToTiyin('abc')).toBeNull();
    expect(tiyinToSum(2_500_005n)).toBe('25000.05');
    expect(tiyinToSum(0n)).toBe('0.00');
  });

  it('proratsiya butun sonli va chegaralangan', () => {
    expect(prorate(3_000n, 1n, 3n)).toBe(1_000n);
    expect(prorate(1_000n, 0n, 10n)).toBe(0n);
    expect(prorate(1_000n, 20n, 10n)).toBe(1_000n);
    expect(prorate(1_000n, 1n, 0n)).toBe(0n);
  });

  it('davrlar: oy oxiri qisiladi, yil', () => {
    expect(addPeriod(new Date('2027-01-31T10:00:00Z'), 'month').toISOString()).toBe(
      '2027-02-28T10:00:00.000Z',
    );
    expect(addPeriod(new Date('2028-01-31T10:00:00Z'), 'month').toISOString()).toBe(
      '2028-02-29T10:00:00.000Z',
    );
    expect(addPeriod(new Date('2027-03-15T00:00:00Z'), 'year').toISOString()).toBe(
      '2028-03-15T00:00:00.000Z',
    );
    expect(addPeriod(new Date('2027-03-15T00:00:00Z'), 'week', 2).toISOString()).toBe(
      '2027-03-29T00:00:00.000Z',
    );
  });

  it("daromad Toshkent oylariga bo'linadi", () => {
    const parts = splitByTashkentMonths(
      new Date('2027-01-20T00:00:00Z'),
      new Date('2027-02-20T00:00:00Z'),
    );
    expect(parts).toHaveLength(2);
    expect(parts.reduce((a, p) => a + p.ms, 0)).toBe(31 * 86_400_000);
  });

  it('order ref 16 raqam, unikal', () => {
    // Bir soniya ichida 200 ta (10^8 variant): to'qnashuv ehtimoli ~2e-4 — avvalgi 10^6 da ~2% edi va test tebranardi.
    const now = new Date('2027-01-01T00:00:00Z');
    const a = new Set(Array.from({ length: 200 }, () => newOrderRef(now)));
    expect(a.size).toBeGreaterThanOrEqual(199);
    for (const r of a) expect(r).toMatch(ORDER_REF_RE);
  });

  it("karta brendi BIN bo'yicha", () => {
    expect(brandOf('860006******1234')).toBe('uzcard');
    expect(brandOf('9860 12** **** 1234')).toBe('humo');
    expect(brandOf('4111********1111')).toBe('visa');
    expect(brandOf('5500********0004')).toBe('mastercard');
    expect(brandOf('')).toBe('other');
  });

  it('Payme xatolari lokalizatsiyalangan', () => {
    const e = new PaymeError(PAYME_ERRORS.ORDER_NOT_FOUND, 'order_id').toJSON();
    expect(e.code).toBe(-31050);
    expect(e.message).toEqual(
      expect.objectContaining({
        uz: expect.any(String),
        ru: expect.any(String),
        en: expect.any(String),
      }),
    );
    expect(e.data).toBe('order_id');
  });

  it('payload tozalash: karta/token maydonlari yashiriladi', () => {
    const out = scrubPayload({
      params: { card: { number: '8600123412341234' }, token: 'secret', amount: 100 },
    }) as { params: Record<string, unknown> };
    expect(JSON.stringify(out)).not.toContain('8600123412341234');
    expect(JSON.stringify(out)).not.toContain('secret');
    expect(out.params.amount).toBe(100);
  });
});

describe('BillingConfig', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('IP allowlist: CIDR, "*", dev\'da bo\'sh = ochiq', () => {
    process.env.PAYME_IP_ALLOWLIST = '10.0.0.0/8, 192.168.1.5/32';
    process.env.CLICK_IP_ALLOWLIST = '*';
    process.env.UZUM_IP_ALLOWLIST = '';
    const c = new BillingConfig();
    expect(c.ipAllowed('payme', '10.2.3.4')).toBe(true);
    expect(c.ipAllowed('payme', '::ffff:192.168.1.5')).toBe(true);
    expect(c.ipAllowed('payme', '192.168.1.6')).toBe(false);
    expect(c.ipAllowed('payme', null)).toBe(false);
    expect(c.ipAllowed('click', '8.8.8.8')).toBe(true);
    expect(c.ipAllowed('uzum', '8.8.8.8')).toBe(true);
  });

  it("production: sandbox taqiqlangan, bo'sh allowlist yopiq", () => {
    Object.assign(process.env, {
      NODE_ENV: 'production',
      APP_ENV: 'production',
      BILLING_SANDBOX: 'true',
      BILLING_WEB_RETURN_URL: 'http://localhost:3000/premium/return',
      BILLING_INVITE_URL: 'https://example.uz/premium/invite',
    });
    expect(() => new BillingConfig()).toThrow(/BILLING_WEB_RETURN_URL/);
    process.env.BILLING_WEB_RETURN_URL = 'https://example.uz/premium/return';
    expect(() => new BillingConfig()).toThrow(/BILLING_SANDBOX/);
    Object.assign(process.env, {
      BILLING_SANDBOX: '',
      PAYME_MERCHANT_ID: 'm',
      PAYME_KEY: 'k',
      PAYME_IP_ALLOWLIST: '',
    });
    const c = new BillingConfig();
    expect(c.sandbox).toBe(false);
    expect(c.ipAllowed('payme', '1.2.3.4')).toBe(false);
    expect(c.paymeCheckoutUrl).toBe('https://checkout.paycom.uz');
  });

  it("kalitlar: seyf (payments.*) > env; seyfda bo'lmasa env zaxirasi", () => {
    Object.assign(process.env, {
      OCTO_SHOP_ID: '111',
      OCTO_SECRET: 'env-secret',
      UZUM_SERVICE_ID: 'env-svc',
      UZUM_WEBHOOK_LOGIN: '',
      UZUM_WEBHOOK_PASSWORD: '',
    });
    const vault: Record<string, Record<string, string | undefined>> = {
      'payments.uzum': {
        serviceId: 'vault-svc',
        webhookLogin: 'vlogin',
        webhookPassword: 'vpass',
        hmacSecret: undefined,
      },
      'payments.card': {
        shopId: undefined,
        secret: 'vault-secret',
        uniqueKey: 'vault-uk',
        apiUrl: 'https://secure.octo.uz',
      },
    };
    const c = new BillingConfig({ peek: (id: string) => vault[id] ?? {} } as never);
    expect(c.env).toMatchObject({
      UZUM_SERVICE_ID: 'vault-svc',
      UZUM_WEBHOOK_LOGIN: 'vlogin',
      OCTO_SHOP_ID: '111',
      OCTO_SECRET: 'vault-secret',
      OCTO_UNIQUE_KEY: 'vault-uk',
    });
    expect(c.isConfigured('uzum')).toBe(true);
    expect(c.isConfigured('card')).toBe(true);
    expect(new BillingConfig().isConfigured('uzum')).toBe(false); // seyfsiz — faqat env (login/parol yo'q)
  });
});
