import type { PresaleLedgerEntry, PresaleLedgerType } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { SettingsService } from '../settings/settings.service';
import { PresaleLedgerService, presaleHoldChannelOf } from './presale-ledger.service';
import { isRestorable, refundNotificationKey } from './presale-refund.service';

/**
 * Ledger: qaytarish va uni bekor qilish (tiklash) — aynan teskari yozuvlar, sikllar, payout hold, idempotentlik.
 * Soxta tranzaksiya `(purchaseId, type, cycle)` unikal kalitini (skipDuplicates) taqlid qiladi.
 */
const DAY = 86_400_000;

function fakeTx() {
  const rows: PresaleLedgerEntry[] = [];
  const tx = {
    presaleLedgerEntry: {
      findMany: async ({ where }: { where: { purchaseId: string } }) =>
        rows.filter((r) => r.purchaseId === where.purchaseId),
      createMany: async ({ data }: { data: Partial<PresaleLedgerEntry>[] }) => {
        let count = 0;
        for (const d of data) {
          const cycle = d.cycle ?? 0;
          if (
            rows.some(
              (r) => r.purchaseId === d.purchaseId && r.type === d.type && r.cycle === cycle,
            )
          )
            continue;
          rows.push({
            id: String(rows.length),
            presaleId: d.presaleId!,
            artistId: d.artistId!,
            purchaseId: d.purchaseId ?? null,
            type: d.type!,
            amountMinor: d.amountMinor!,
            availableAt: d.availableAt!,
            note: d.note ?? null,
            cycle,
            createdAt: new Date(),
          });
          count++;
        }
        return { count };
      },
    },
  };
  return { rows, tx: tx as never };
}

const settings = {
  get: async (k: string) =>
    ({
      presale_commission_percent: 15,
      presale_store_fee_percent: 30,
      presale_payout_hold_days: 14,
      presale_payout_hold_days_apple: 76,
      presale_payout_hold_days_google: 46,
    })[k],
} as unknown as SettingsService;
const ledger = new PresaleLedgerService({} as PrismaService, settings);
const purchase = { id: 'pur-1', amountMinor: 1_000_000n } as never;
const presale = { id: 'ps-1', artistId: 'ar-1' };
const applePur = { id: 'pur-1', provider: 'app_store' };
const localPur = { id: 'pur-1', provider: 'click' };
const sum = (rows: PresaleLedgerEntry[]) => rows.reduce((a, r) => a + r.amountMinor, 0n);
const of = (rows: PresaleLedgerEntry[], t: PresaleLedgerType) => rows.filter((r) => r.type === t);

describe('PresaleLedgerService — qaytarishni bekor qilish', () => {
  it("to'liq qaytarish → tiklash: artist balansi aynan sotuvdagidek, takror chaqiruv ikki marta yozmaydi", async () => {
    const { rows, tx } = fakeTx();
    const paidAt = new Date(Date.now() - 20 * DAY);
    await ledger.recordSale(tx, purchase, presale, { paidAt, channel: 'apple' });
    const net = sum(rows);
    expect(net).toBe(1_000_000n - 150_000n - 300_000n);
    expect(await ledger.recordRefund(tx, 'pur-1')).toBe(0);
    expect(sum(rows)).toBe(0n);
    const now = new Date();
    expect(await ledger.recordRefundReversal(tx, applePur, now)).toBe(0);
    expect(sum(rows)).toBe(net);
    expect(of(rows, 'refund_reversal')[0]!.amountMinor).toBe(1_000_000n);
    expect(of(rows, 'refund_commission_reversal')[0]!.amountMinor).toBe(-150_000n);
    expect(of(rows, 'refund_store_fee_reversal')[0]!.amountMinor).toBe(-300_000n);
    // Apple sotuvi: qayta kredit Apple hold'i bilan ushlanadi (hozir + 76 kun > sotuvning availableAt).
    for (const r of rows.filter((x) => x.type.endsWith('_reversal')))
      expect(r.availableAt.getTime()).toBe(now.getTime() + 76 * DAY);
    // Takror (qayta yuborilgan hodisa): sikl 1 da bekor qilinadigan qaytarish yo'q — hech narsa yozilmaydi.
    expect(await ledger.recordRefundReversal(tx, applePur, now)).toBeNull();
    expect(rows).toHaveLength(9);
  });

  it('hold hali tugamagan sotuv: tiklangan pul sotuvning availableAt sidan oldin chiqmaydi', async () => {
    const { rows, tx } = fakeTx();
    const paidAt = new Date();
    await ledger.recordSale(tx, purchase, presale, { paidAt, channel: 'local' });
    await ledger.recordRefund(tx, 'pur-1');
    await ledger.recordRefundReversal(tx, localPur, new Date(paidAt.getTime() - 30 * DAY));
    const sale = of(rows, 'sale')[0]!;
    expect(of(rows, 'refund_reversal')[0]!.availableAt).toEqual(sale.availableAt);
    expect(of(rows, 'refund_store_fee_reversal')).toHaveLength(0);
  });

  it("qaytarish → tiklash → yana qaytarish → yana tiklash: har sikl alohida, yig'indi to'g'ri", async () => {
    const { rows, tx } = fakeTx();
    await ledger.recordSale(tx, purchase, presale, { paidAt: new Date(), channel: 'apple' });
    const net = sum(rows);
    await ledger.recordRefund(tx, 'pur-1');
    await ledger.recordRefundReversal(tx, applePur);
    expect(await ledger.recordRefund(tx, 'pur-1')).toBe(1);
    expect(sum(rows)).toBe(0n);
    // Takroriy qaytarish hodisasi shu siklda — yozilmaydi.
    await ledger.recordRefund(tx, 'pur-1');
    expect(sum(rows)).toBe(0n);
    expect(await ledger.recordRefundReversal(tx, applePur)).toBe(1);
    expect(sum(rows)).toBe(net);
    expect(of(rows, 'refund').map((r) => r.cycle)).toEqual([0, 1]);
  });

  it("qisman qaytarish aynan o'sha miqdorda teskari yoziladi", async () => {
    const { rows, tx } = fakeTx();
    await ledger.recordSale(tx, purchase, presale, { paidAt: new Date(), channel: 'local' });
    const net = sum(rows);
    await ledger.recordRefund(tx, 'pur-1', { num: 1n, den: 4n });
    expect(of(rows, 'refund')[0]!.amountMinor).toBe(-250_000n);
    await ledger.recordRefundReversal(tx, localPur);
    expect(sum(rows)).toBe(net);
  });

  it('sotuvsiz yoki qaytarishsiz xarid — tiklash hech narsa yozmaydi', async () => {
    const { rows, tx } = fakeTx();
    expect(await ledger.recordRefundReversal(tx, localPur)).toBeNull();
    await ledger.recordSale(tx, purchase, presale, { paidAt: new Date(), channel: 'local' });
    expect(await ledger.recordRefundReversal(tx, localPur)).toBeNull();
    expect(rows).toHaveLength(2);
  });
});

describe("PresaleLedgerService — kanal bo'yicha payout hold", () => {
  const paidAt = new Date('2026-12-01T10:00:00Z');
  const availableAt = (rows: PresaleLedgerEntry[]) => [
    ...new Set(rows.map((r) => r.availableAt.getTime())),
  ];

  it('provayder → kanal', () => {
    expect(presaleHoldChannelOf('app_store')).toBe('apple');
    expect(presaleHoldChannelOf('google_play')).toBe('google');
    for (const p of ['click', 'payme', 'uzum', 'octo', 'card'])
      expect(presaleHoldChannelOf(p)).toBe('local');
  });

  it.each([
    ['local', 14, false],
    ['apple', 76, true],
    ['google', 46, true],
  ] as const)(
    '%s: availableAt = paidAt + %i kun; store_fee faqat doʻkonda',
    async (channel, days, store) => {
      const { rows, tx } = fakeTx();
      await ledger.recordSale(tx, purchase, presale, { paidAt, channel });
      expect(availableAt(rows)).toEqual([paidAt.getTime() + days * DAY]);
      expect(of(rows, 'store_fee')).toHaveLength(store ? 1 : 0);
      expect(await ledger.holdDays(channel)).toBe(days);
    },
  );

  it('tiklash: max(sotuvning availableAt, hozir + kanal hold) — Google va mahalliy', async () => {
    const g = fakeTx();
    await ledger.recordSale(g.tx, purchase, presale, { paidAt, channel: 'google' });
    await ledger.recordRefund(g.tx, 'pur-1');
    // Sotuvdan 10 kun keyin tiklandi: hozir + 46 > paidAt + 46.
    const later = new Date(paidAt.getTime() + 10 * DAY);
    await ledger.recordRefundReversal(g.tx, { id: 'pur-1', provider: 'google_play' }, later);
    expect(of(g.rows, 'refund_reversal')[0]!.availableAt.getTime()).toBe(
      later.getTime() + 46 * DAY,
    );

    // Apple sotuvi (76 kun) darhol tiklansa — sotuvning availableAt dan oldin chiqmaydi.
    const a = fakeTx();
    await ledger.recordSale(a.tx, purchase, presale, { paidAt, channel: 'apple' });
    await ledger.recordRefund(a.tx, 'pur-1');
    await ledger.recordRefundReversal(a.tx, applePur, paidAt);
    expect(of(a.rows, 'refund_reversal')[0]!.availableAt.getTime()).toBe(
      paidAt.getTime() + 76 * DAY,
    );

    // Mahalliy: 14 kunlik hold.
    const l = fakeTx();
    await ledger.recordSale(l.tx, purchase, presale, { paidAt, channel: 'local' });
    await ledger.recordRefund(l.tx, 'pur-1');
    const much = new Date(paidAt.getTime() + 40 * DAY);
    await ledger.recordRefundReversal(l.tx, localPur, much);
    expect(of(l.rows, 'refund_reversal')[0]!.availableAt.getTime()).toBe(much.getTime() + 14 * DAY);
  });
});

describe('isRestorable / refundNotificationKey', () => {
  const paidAt = new Date();
  it("do'kon `refunded` va istalgan `manual_required` — ha; mahalliy `refunded`, faol, `requested` — yo'q", () => {
    expect(
      isRestorable({ provider: 'app_store', status: 'refunded', refundState: 'refunded', paidAt }),
    ).toBe(true);
    expect(
      isRestorable({
        provider: 'google_play',
        status: 'refunded',
        refundState: 'refunded',
        paidAt,
      }),
    ).toBe(true);
    expect(
      isRestorable({
        provider: 'click',
        status: 'canceled',
        refundState: 'manual_required',
        paidAt,
      }),
    ).toBe(true);
    expect(
      isRestorable({ provider: 'payme', status: 'refunded', refundState: 'refunded', paidAt }),
    ).toBe(false);
    expect(
      isRestorable({ provider: 'app_store', status: 'paid', refundState: 'none', paidAt }),
    ).toBe(false);
    expect(
      isRestorable({ provider: 'octo', status: 'canceled', refundState: 'requested', paidAt }),
    ).toBe(false);
    expect(
      isRestorable({
        provider: 'click',
        status: 'canceled',
        refundState: 'manual_required',
        paidAt: null,
      }),
    ).toBe(false);
  });
  it('tiklangan xarid yana qaytarilsa — yangi bildirishnoma kaliti', () => {
    expect(refundNotificationKey({ id: 'p', restoredAt: null })).toBe('presale-refund:p');
    expect(refundNotificationKey({ id: 'p', restoredAt: new Date(5) })).toBe('presale-refund:p:5');
  });
});
