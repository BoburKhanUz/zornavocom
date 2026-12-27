import { Injectable, Logger } from '@nestjs/common';
import type { FiscalReceipt, Payment, Prisma, Refund } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { toJson } from './core/payment-meta';
import { ClickMerchantClient } from './providers/click/click-merchant.client';
import type { Tx } from './subscription-lifecycle.service';

export interface FiscalItem {
  title: string;
  /** Birlik narxi, tiyin. */
  priceMinor: bigint;
  count: number;
  ikpuCode: string;
  packageCode: string;
  vatPercent: number;
}

/** Payme `SetFiscalData` `fiscal_data`. */
export interface PaymeFiscalData {
  receipt_id?: number | string;
  status_code?: number;
  message?: string;
  terminal_id?: string;
  fiscal_sign?: string;
  qr_code_url?: string;
  date?: string;
}

/**
 * Fiskal cheklar (O'zbekiston: onlayn NKM / OFD, soliq.uz). Har bir muvaffaqiyatli to'lovga `sale`, har bir
 * qaytarishga `refund` turidagi `fiscal_receipts` qatori yoziladi va provayder fiskallashtirgach `issued` bo'ladi:
 *
 * - **Payme**: `CheckPerformTransaction` javobida `detail` (IKPU, qadoq kodi, QQS) beriladi → Payme chekni o'zi
 *   fiskallashtiradi va `SetFiscalData` bilan bizga fiskal belgi/QR yuboradi (PaymeMerchantService).
 * - **Click**: `complete` dan keyin Merchant API `ofd_data/submit_items` → `ofd_data/{payment_id}` dan QR (shu servis).
 * - **Uzum, Octo**: fiskallashtirish provayder tomonida merchant shartnomasida yoqiladi (Octo — `basket` dagi `spic`);
 *   chek `pending` qoladi va admin panelda ko'rinadi.
 *
 * Merchant shartnomasi talab qiladi: STIR (TIN), IKPU kodi (tasnif.soliq.uz, "musiqa streaming obunasi"), qadoq
 * (package) kodi, QQS stavkasi (`billing_fiscal` sozlamasi), Payme kabinetida fiskallashtirishni yoqish, Click OFD ulash.
 */
@Injectable()
export class FiscalService {
  private readonly logger = new Logger(FiscalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly click: ClickMerchantClient,
  ) {}

  /** Chek pozitsiyasi. `purpose = presale` — `presale_fiscal` (bo'sh maydonlar `billing_fiscal` dan). */
  async items(
    amountMinor: bigint,
    locale = 'uz-Latn',
    purpose: Payment['purpose'] = 'subscription',
  ): Promise<FiscalItem[] | null> {
    const base = await this.settings.get('billing_fiscal');
    const over = purpose === 'presale' ? await this.settings.get('presale_fiscal') : null;
    const cfg = over
      ? {
          ikpuCode: over.ikpuCode || base.ikpuCode,
          packageCode: over.ikpuCode ? over.packageCode : base.packageCode,
          vatPercent: over.vatPercent ?? base.vatPercent,
          title: over.title,
        }
      : base;
    if (!cfg.ikpuCode) return null;
    return [
      {
        title: (
          cfg.title[locale] ??
          cfg.title['uz-Latn'] ??
          Object.values(cfg.title)[0] ??
          'ZoʻrNavo Premium'
        ).slice(0, 128),
        priceMinor: amountMinor,
        count: 1,
        ikpuCode: cfg.ikpuCode,
        packageCode: cfg.packageCode,
        vatPercent: cfg.vatPercent,
      },
    ];
  }

  /** Payme `detail` (receipt_type 0 — sotuv). IKPU sozlanmagan bo'lsa undefined. */
  async paymeDetail(
    amountMinor: bigint,
    purpose: Payment['purpose'] = 'subscription',
  ): Promise<Record<string, unknown> | undefined> {
    const items = await this.items(amountMinor, 'uz-Latn', purpose);
    if (!items) return undefined;
    return {
      receipt_type: 0,
      items: items.map((i) => ({
        title: i.title,
        price: Number(i.priceMinor),
        count: i.count,
        code: i.ikpuCode,
        package_code: i.packageCode,
        vat_percent: i.vatPercent,
      })),
    };
  }

  /** QQS summasi (narx QQS bilan): amount * p / (100 + p). */
  static vatOf(amountMinor: bigint, vatPercent: number): bigint {
    if (!vatPercent) return 0n;
    return (amountMinor * BigInt(vatPercent)) / BigInt(100 + vatPercent);
  }

  async createSaleReceipt(tx: Tx, payment: Payment): Promise<FiscalReceipt | null> {
    if (payment.amountMinor <= 0n) return null;
    const existing = await tx.fiscalReceipt.findFirst({
      where: { paymentId: payment.id, type: 'sale' },
    });
    if (existing) return existing;
    return tx.fiscalReceipt.create({
      data: {
        paymentId: payment.id,
        type: 'sale',
        status: 'pending',
        provider: payment.provider,
        amountMinor: payment.amountMinor,
        currency: payment.currency,
      },
    });
  }

  async createRefundReceipt(tx: Tx, refund: Refund): Promise<FiscalReceipt> {
    return tx.fiscalReceipt.create({
      data: {
        paymentId: refund.paymentId,
        refundId: refund.id,
        type: 'refund',
        status: 'pending',
        provider: refund.provider,
        amountMinor: refund.amountMinor,
        currency: refund.currency,
      },
    });
  }

  /** Payme `SetFiscalData` (PERFORM — sotuv, CANCEL — qaytarish). */
  async applyPaymeFiscalData(
    paymentId: string,
    type: 'PERFORM' | 'CANCEL',
    data: PaymeFiscalData,
  ): Promise<void> {
    const kind = type === 'PERFORM' ? 'sale' : 'refund';
    const receipt = await this.prisma.fiscalReceipt.findFirst({
      where: { paymentId, type: kind },
      orderBy: { createdAt: 'desc' },
    });
    const ok = data.status_code === undefined || data.status_code === 0;
    const fields = {
      status: ok ? ('issued' as const) : ('failed' as const),
      receiptId: data.receipt_id !== undefined ? String(data.receipt_id).slice(0, 128) : null,
      fiscalSign: data.fiscal_sign?.slice(0, 128) ?? null,
      terminalId: data.terminal_id?.slice(0, 64) ?? null,
      qrCodeUrl: data.qr_code_url?.slice(0, 500) ?? null,
      issuedAt: ok ? (data.date ? parseFiscalDate(data.date) : new Date()) : null,
      rawPayload: toJson(data) as Prisma.InputJsonValue,
    };
    if (receipt)
      await this.prisma.fiscalReceipt.update({ where: { id: receipt.id }, data: fields });
    else {
      const p = await this.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
      await this.prisma.fiscalReceipt.create({
        data: {
          paymentId,
          type: kind,
          provider: 'payme',
          amountMinor: p.amountMinor,
          currency: p.currency,
          ...fields,
        },
      });
    }
  }

  /** Click OFD: sotuv chekini yuborish va QR olish. Xato bo'lsa chek `pending` qoladi (fiscal_retry job). */
  async submitClickSale(paymentId: string): Promise<'issued' | 'pending' | 'skipped'> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.provider !== 'click' || !payment.providerTransactionId)
      return 'skipped';
    const receipt = await this.prisma.fiscalReceipt.findFirst({
      where: { paymentId, type: 'sale' },
    });
    if (!receipt || receipt.status === 'issued') return 'skipped';
    const items = await this.items(payment.amountMinor, 'uz-Latn', payment.purpose);
    if (!items) return 'pending';
    try {
      const sub = await this.click.submitOfdItems(
        payment.providerTransactionId,
        items.map((i) => ({
          Name: i.title,
          SPIC: i.ikpuCode,
          PackageCode: i.packageCode,
          Price: Number(i.priceMinor),
          Amount: i.count,
          VAT: Number(FiscalService.vatOf(i.priceMinor * BigInt(i.count), i.vatPercent)),
          VATPercent: i.vatPercent,
        })),
        payment.amountMinor,
      );
      if (sub.error_code !== 0) throw new Error(`Click OFD: ${sub.error_code} ${sub.error_note}`);
      const qr = await this.click.getOfdQr(payment.providerTransactionId);
      await this.prisma.fiscalReceipt.update({
        where: { id: receipt.id },
        data: {
          status: qr.error_code === 0 && qr.qrCodeURL ? 'issued' : 'pending',
          qrCodeUrl: qr.qrCodeURL?.slice(0, 500) ?? null,
          fiscalSign: qr.fiscal_sign?.slice(0, 128) ?? null,
          terminalId: qr.terminal_id?.slice(0, 64) ?? null,
          issuedAt: qr.qrCodeURL ? new Date() : null,
          rawPayload: toJson(qr) as Prisma.InputJsonValue,
        },
      });
      return qr.qrCodeURL ? 'issued' : 'pending';
    } catch (err) {
      this.logger.warn(
        { err: (err as Error).message, paymentId },
        'Click OFD cheki yuborilmadi — keyin qayta urinadi',
      );
      return 'pending';
    }
  }

  /** fiscal_retry job: kutilayotgan Click cheklari. */
  async retryPending(limit: number): Promise<number> {
    const rows = await this.prisma.fiscalReceipt.findMany({
      where: {
        status: 'pending',
        type: 'sale',
        provider: 'click',
        createdAt: { lt: new Date(Date.now() - 60_000) },
      },
      take: limit,
      orderBy: { createdAt: 'asc' },
    });
    let issued = 0;
    for (const r of rows)
      if (r.paymentId && (await this.submitClickSale(r.paymentId)) === 'issued') issued++;
    return issued;
  }
}

/** Payme `date` "YYYYMMDDHHmmss" (Toshkent vaqti) yoki ISO. */
function parseFiscalDate(v: string): Date {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(v);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 5, +m[5], +m[6]));
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}
