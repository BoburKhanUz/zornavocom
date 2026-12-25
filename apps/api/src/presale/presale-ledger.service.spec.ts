import type { PresaleLedgerEntry, PresaleLedgerType } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { SettingsService } from '../settings/settings.service';
import { PresaleLedgerService } from './presale-ledger.service';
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
    })[k],
} as unknown as SettingsService;
const ledger = new PresaleLedgerService({} as PrismaService, settings);
const purchase = { id: 'pur-1', amountMinor: 1_000_000n } as never;
const presale = { id: 'ps-1', artistId: 'ar-1' };
const sum = (rows: PresaleLedgerEntry[]) => rows.reduce((a, r) => a + r.amountMinor, 0n);
const of = (rows: PresaleLedgerEntry[], t: PresaleLedgerType) => rows.filter((r) => r.type === t);

describe('PresaleLedgerService — qaytarishni bekor qilish', () => {
  it("to'liq qaytarish → tiklash: artist balansi aynan sotuvdagidek, takror chaqiruv ikki marta yozmaydi", async () => {
    const { rows, tx } = fakeTx();
    const paidAt = new Date(Date.now() - 20 * DAY);
    await ledger.recordSale(tx, purchase, presale, { paidAt, viaStore: true });
    const net = sum(rows);
    expect(net).toBe(1_000_000n - 150_000n - 300_000n);
    expect(await ledger.recordRefund(tx, 'pur-1')).toBe(0);
    expect(sum(rows)).toBe(0n);
    const now = new Date();
    expect(await ledger.recordRefundReversal(tx, 'pur-1', now)).toBe(0);
    expect(sum(rows)).toBe(net);
    expect(of(rows, 'refund_reversal')[0]!.amountMinor).toBe(1_000_000n);
    expect(of(rows, 'refund_commission_reversal')[0]!.amountMinor).toBe(-150_000n);
    expect(of(rows, 'refund_store_fee_reversal')[0]!.amountMinor).toBe(-300_000n);
    // Hold o'tgan sotuv: qayta kredit yangi hold bilan ushlanadi (hozir + 14 kun).
    for (const r of rows.filter((x) => x.type.endsWith('_reversal')))
      expect(r.availableAt.getTime()).toBe(now.getTime() + 14 * DAY);
    // Takror (qayta yuborilgan hodisa): sikl 1 da bekor qilinadigan qaytarish yo'q — hech narsa yozilmaydi.
    expect(await ledger.recordRefundReversal(tx, 'pur-1', now)).toBeNull();
    expect(rows).toHaveLength(9);
  });

  it('hold hali tugamagan sotuv: tiklangan pul sotuvning availableAt sidan oldin chiqmaydi', async () => {
    const { rows, tx } = fakeTx();
    const paidAt = new Date();
    await ledger.recordSale(tx, purchase, presale, { paidAt, viaStore: false });
    await ledger.recordRefund(tx, 'pur-1');
    await ledger.recordRefundReversal(tx, 'pur-1', new Date(paidAt.getTime() - 30 * DAY));
    const sale = of(rows, 'sale')[0]!;
    expect(of(rows, 'refund_reversal')[0]!.availableAt).toEqual(sale.availableAt);
    expect(of(rows, 'refund_store_fee_reversal')).toHaveLength(0);
  });

  it("qaytarish → tiklash → yana qaytarish → yana tiklash: har sikl alohida, yig'indi to'g'ri", async () => {
    const { rows, tx } = fakeTx();
    await ledger.recordSale(tx, purchase, presale, { paidAt: new Date(), viaStore: true });
    const net = sum(rows);
    await ledger.recordRefund(tx, 'pur-1');
    await ledger.recordRefundReversal(tx, 'pur-1');
    expect(await ledger.recordRefund(tx, 'pur-1')).toBe(1);
    expect(sum(rows)).toBe(0n);
    // Takroriy qaytarish hodisasi shu siklda — yozilmaydi.
    await ledger.recordRefund(tx, 'pur-1');
    expect(sum(rows)).toBe(0n);
    expect(await ledger.recordRefundReversal(tx, 'pur-1')).toBe(1);
    expect(sum(rows)).toBe(net);
    expect(of(rows, 'refund').map((r) => r.cycle)).toEqual([0, 1]);
  });

  it("qisman qaytarish aynan o'sha miqdorda teskari yoziladi", async () => {
    const { rows, tx } = fakeTx();
    await ledger.recordSale(tx, purchase, presale, { paidAt: new Date(), viaStore: false });
    const net = sum(rows);
    await ledger.recordRefund(tx, 'pur-1', { num: 1n, den: 4n });
    expect(of(rows, 'refund')[0]!.amountMinor).toBe(-250_000n);
    await ledger.recordRefundReversal(tx, 'pur-1');
    expect(sum(rows)).toBe(net);
  });

  it('sotuvsiz yoki qaytarishsiz xarid — tiklash hech narsa yozmaydi', async () => {
    const { rows, tx } = fakeTx();
    expect(await ledger.recordRefundReversal(tx, 'pur-1')).toBeNull();
    await ledger.recordSale(tx, purchase, presale, { paidAt: new Date(), viaStore: false });
    expect(await ledger.recordRefundReversal(tx, 'pur-1')).toBeNull();
    expect(rows).toHaveLength(2);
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
