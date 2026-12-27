import { Injectable, Logger } from '@nestjs/common';
import type { BillingProvider, Prisma } from '@prisma/client';
import { PRESALE_ERROR_CODES, type PresalePurchaseStatusView } from '@zornavo/shared';
import { toJson } from '../billing/core/payment-meta';
import { newOrderRef } from '../billing/core/order-ref';
import { BillingEntitlementService } from '../billing/entitlement.service';
import { AppException, Errors } from '../common/errors/app-exception';
import { isUniqueViolation } from '../billing/subscription-lifecycle.service';
import { PrismaService } from '../prisma/prisma.service';
import { PresaleCheckoutService, type CheckoutCtx } from './presale-checkout.service';
import { PresalePaymentsHandler } from './presale-payments.handler';
import { presaleHoldChannelOf } from './presale-ledger.service';
import { PresaleService } from './presale.service';
import { PresaleConfig } from './presale.config';
import { AppleAppStoreClient, AppleVerificationError } from './store/apple-app-store.client';
import { GooglePlayClient, GoogleVerificationError } from './store/google-play.client';

interface VerifiedStorePurchase {
  provider: Extract<BillingProvider, 'app_store' | 'google_play'>;
  transactionId: string;
  productId: string;
  sandbox: boolean;
  raw: Record<string, unknown>;
}

/**
 * App Store / Google Play xaridlari (mobil ilova kanali `apple_iap` / `google_play`). Ilova do'kon xaridini
 * yakunlagach imzolangan tranzaksiyani (Apple JWS) yoki purchase token'ni (Google) yuboradi — server tekshiradi,
 * `payments` (provider app_store/google_play, `provider_transaction_id` unikal — qayta yuborishdan himoya) va
 * `presale_purchases` yozadi, xaridni ochadi. Do'kon — sotuvchi (merchant of record): mahalliy fiskal chek
 * chiqarilmaydi (docs/PRESALE.md, huquqiy TODO). Sandbox xaridi ochiladi, lekin daromad 0 deb yoziladi.
 */
@Injectable()
export class PresaleStoreService {
  private readonly logger = new Logger(PresaleStoreService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly presales: PresaleService,
    private readonly checkout: PresaleCheckoutService,
    private readonly handler: PresalePaymentsHandler,
    private readonly config: PresaleConfig,
    private readonly apple: AppleAppStoreClient,
    private readonly google: GooglePlayClient,
    private readonly entitlements: BillingEntitlementService,
  ) {}

  private async channelProducts(
    presaleId: string,
    channel: 'apple_iap' | 'google_play',
    userId: string,
    ctx: CheckoutCtx,
  ) {
    const platform = channel === 'apple_iap' ? 'ios' : 'android_play';
    const cfg = await this.presales.publicConfig();
    if (this.presales.channelFor(platform, cfg) !== channel)
      throw Errors.forbidden(
        "Bu to'lov usuli hozir mavjud emas",
        PRESALE_ERROR_CODES.channelDisabled,
      );
    const { presale, priceMinor } = await this.checkout.assertCanBuy(userId, presaleId, ctx);
    const product = await this.presales.storeProductFor(channel, Number(priceMinor / 100n));
    if (!product)
      throw Errors.serviceUnavailable(
        PRESALE_ERROR_CODES.storeNotConfigured,
        "Do'kon mahsuloti sozlanmagan",
      );
    return { presale, priceMinor, product };
  }

  async verifyApple(
    userId: string,
    presaleId: string,
    signedTransaction: string,
    ctx: CheckoutCtx,
  ): Promise<PresalePurchaseStatusView> {
    if (!this.config.appleConfigured)
      throw Errors.serviceUnavailable(
        PRESALE_ERROR_CODES.storeNotConfigured,
        'App Store sozlanmagan',
      );
    const replay = await this.replay(userId, 'app_store', signedTransaction, () =>
      this.peekAppleTransactionId(signedTransaction),
    );
    if (replay) return replay;
    const { presale, product } = await this.channelProducts(presaleId, 'apple_iap', userId, ctx);
    let tx;
    try {
      tx = await this.apple.verify(signedTransaction);
    } catch (err) {
      if (err instanceof AppleVerificationError)
        throw Errors.badRequest(
          PRESALE_ERROR_CODES.storeVerificationFailed,
          "Do'kon xaridi tasdiqlanmadi",
          { reason: err.reason },
        );
      throw err;
    }
    // Xarid shu foydalanuvchiga bog'langan bo'lishi shart (ilova `appAccountToken = userId` bilan sotib oladi).
    if (tx.appAccountToken?.toLowerCase() !== userId.toLowerCase())
      throw Errors.badRequest(
        PRESALE_ERROR_CODES.storeVerificationFailed,
        "Do'kon xaridi boshqa hisobga tegishli",
        { reason: 'account_mismatch' },
      );
    if (tx.productId !== product.productId)
      throw Errors.badRequest(
        PRESALE_ERROR_CODES.storeProductMismatch,
        "Do'kon mahsuloti narxga mos emas",
        { expected: product.productId },
      );
    return this.record(
      userId,
      presale.id,
      product.priceUzs,
      {
        provider: 'app_store',
        transactionId: tx.transactionId,
        productId: tx.productId,
        sandbox: tx.environment === 'Sandbox',
        raw: { ...tx },
      },
      ctx,
    );
  }

  async verifyGoogle(
    userId: string,
    presaleId: string,
    productId: string,
    purchaseToken: string,
    ctx: CheckoutCtx,
  ): Promise<PresalePurchaseStatusView> {
    if (!this.config.googleConfigured)
      throw Errors.serviceUnavailable(
        PRESALE_ERROR_CODES.storeNotConfigured,
        'Google Play sozlanmagan',
      );
    const { presale, product } = await this.channelProducts(presaleId, 'google_play', userId, ctx);
    if (productId !== product.productId)
      throw Errors.badRequest(
        PRESALE_ERROR_CODES.storeProductMismatch,
        "Do'kon mahsuloti narxga mos emas",
        { expected: product.productId },
      );
    let p;
    try {
      p = await this.google.verifyAndAcknowledge(productId, purchaseToken, userId);
    } catch (err) {
      if (err instanceof GoogleVerificationError)
        throw Errors.badRequest(
          PRESALE_ERROR_CODES.storeVerificationFailed,
          "Do'kon xaridi tasdiqlanmadi",
          { reason: err.reason },
        );
      throw err;
    }
    const replay = await this.replay(userId, 'google_play', p.orderId);
    if (replay) return replay;
    // purchaseType 0 — litsenziyali tester (sandbox).
    return this.record(
      userId,
      presale.id,
      product.priceUzs,
      {
        provider: 'google_play',
        transactionId: p.orderId,
        productId,
        sandbox: p.purchaseType === 0,
        raw: { ...p },
      },
      ctx,
    );
  }

  /** JWS payload'dan transactionId (faqat replay qidiruvi uchun — tekshiruv baribir to'liq o'tadi). */
  private peekAppleTransactionId(jws: string): string | null {
    try {
      return (
        (
          JSON.parse(Buffer.from(jws.split('.')[1] ?? '', 'base64url').toString('utf8')) as {
            transactionId?: string;
          }
        ).transactionId ?? null
      );
    } catch {
      return null;
    }
  }

  /**
   * Ilova bir tranzaksiyani qayta yuborsa (tarmoq uzilishi) — o'sha xarid holati qaytadi. Boshqa foydalanuvchi
   * yuborsa — rad (PRESALE_TRANSACTION_USED).
   */
  private async replay(
    userId: string,
    provider: 'app_store' | 'google_play',
    raw: string,
    extract?: () => string | null,
  ): Promise<PresalePurchaseStatusView | null> {
    const transactionId = extract ? extract() : raw;
    if (!transactionId) return null;
    const existing = await this.prisma.presalePurchase.findFirst({
      where: { provider, storeTransactionId: transactionId },
      select: { id: true, userId: true },
    });
    if (!existing) return null;
    if (existing.userId !== userId)
      throw Errors.conflict(
        PRESALE_ERROR_CODES.transactionUsed,
        'Bu tranzaksiya allaqachon ishlatilgan',
      );
    return this.checkout.purchaseStatus(userId, existing.id);
  }

  private async record(
    userId: string,
    presaleId: string,
    priceUzs: number,
    v: VerifiedStorePurchase,
    ctx: CheckoutCtx,
  ): Promise<PresalePurchaseStatusView> {
    const gross = BigInt(priceUzs) * 100n;
    try {
      const purchaseId = await this.prisma.$transaction(async (tx) => {
        await tx.presalePurchase.updateMany({
          where: { presaleId, userId, status: 'pending' },
          data: { status: 'canceled' },
        });
        const now = new Date();
        const payment = await tx.payment.create({
          data: {
            userId,
            subscriptionId: null,
            purpose: 'presale',
            provider: v.provider,
            status: 'succeeded',
            amountMinor: gross,
            currency: 'UZS',
            orderRef: newOrderRef(),
            providerTransactionId: v.transactionId,
            paidAt: now,
            metadata: toJson({
              kind: 'presale_store',
              presaleId,
              productId: v.productId,
              sandbox: v.sandbox,
            }) as Prisma.InputJsonValue,
          },
        });
        const purchase = await tx.presalePurchase.create({
          data: {
            presaleId,
            userId,
            status: 'pending',
            provider: v.provider,
            amountMinor: gross,
            basePriceMinor: gross,
            payMoreMinor: 0n,
            paymentId: payment.id,
            storeTransactionId: v.transactionId,
            storeProductId: v.productId,
            deviceInstallId: ctx.deviceInstallId,
            ip: ctx.ip,
          },
        });
        const r = await this.handler.fulfil(tx, purchase.id, {
          paidAt: now,
          channel: presaleHoldChannelOf(v.provider),
          grossMinor: v.sandbox ? 0n : gross,
        });
        return r.purchase.id;
      });
      await this.entitlements.invalidate([userId]).catch(() => undefined);
      return this.checkout.purchaseStatus(userId, purchaseId);
    } catch (err) {
      if (err instanceof AppException) throw err;
      if (isUniqueViolation(err)) {
        const again = await this.replay(userId, v.provider, v.transactionId);
        if (again) return again;
        throw Errors.conflict(
          PRESALE_ERROR_CODES.alreadyPurchased,
          'Siz bu relizni allaqachon sotib olgansiz',
        );
      }
      this.logger.error({ err, provider: v.provider }, "Do'kon xaridini yozib bo'lmadi");
      throw err;
    }
  }
}
