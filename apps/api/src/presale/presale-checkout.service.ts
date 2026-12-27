import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  PRESALE_ERROR_CODES,
  type PresaleCheckoutRequest,
  type PresaleCheckoutResponse,
  type PresalePurchaseStatusView,
} from '@zornavo/shared';
import { minorToNumber } from '../billing/core/money';
import { newOrderRef } from '../billing/core/order-ref';
import { toJson } from '../billing/core/payment-meta';
import { addMinutes } from '../billing/core/periods';
import { PaymentsService } from '../billing/payments.service';
import { ProviderRegistry } from '../billing/providers/provider.registry';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { PresaleAccessService } from './presale-access.service';
import { PresaleService } from './presale.service';
import { PresaleConfig } from './presale.config';

export interface CheckoutCtx {
  locale: string;
  ip: string | null;
  deviceInstallId: string | null;
}

/**
 * Mahalliy provayderlar (Click, Payme, Uzum, karta/Octo) orqali presale xaridi — mavjud billing yadrosi ustida:
 * `payments.purpose = presale` + `presale_purchases` (pending). Pul yechilgach provayder callback'i
 * `PaymentsService.markSucceeded` → `PresalePaymentsHandler.onSucceeded` (xarid ochiladi) → fiskal chek.
 * Firibgarlikka qarshi: bitta foydalanuvchi — bitta xarid; soatlik tezlik (foydalanuvchi va qurilma/IP);
 * artist o'z relizini (o'zi yoki jamoasi) sotib ololmaydi.
 */
@Injectable()
export class PresaleCheckoutService {
  private readonly logger = new Logger(PresaleCheckoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly presales: PresaleService,
    private readonly access: PresaleAccessService,
    private readonly providers: ProviderRegistry,
    private readonly payments: PaymentsService,
    private readonly config: PresaleConfig,
  ) {}

  /** Ikkala kanal (mahalliy va do'kon) uchun umumiy tekshiruvlar. Qaytaradi: presale va samarali narx (tiyin). */
  async assertCanBuy(
    userId: string,
    presaleId: string,
    ctx: Pick<CheckoutCtx, 'ip' | 'deviceInstallId'>,
  ) {
    if (!(await this.settings.get('presale_enabled')))
      throw Errors.forbidden('Erta tinglash yoqilmagan', PRESALE_ERROR_CODES.disabled);
    const p = await this.prisma.presale.findUnique({ where: { id: presaleId } });
    if (!p) throw Errors.notFound('Erta tinglash topilmadi', PRESALE_ERROR_CODES.notFound);
    const now = new Date();
    if (p.status !== 'live' || p.startsAt > now || p.premiereAt <= now)
      throw Errors.conflict(PRESALE_ERROR_CODES.notLive, 'Erta tinglash hozir sotuvda emas');
    if (await this.prisma.presalePurchase.count({ where: { presaleId, userId, status: 'paid' } }))
      throw Errors.conflict(
        PRESALE_ERROR_CODES.alreadyPurchased,
        'Siz bu relizni allaqachon sotib olgansiz',
      );
    if (await this.access.isTeam(userId, [p.artistId], p.labelId ? [p.labelId] : []))
      throw Errors.forbidden(
        "O'z relizingizni sotib olib bo'lmaydi",
        PRESALE_ERROR_CODES.selfPurchase,
      );
    const hourAgo = new Date(now.getTime() - 3_600_000);
    const [perUser, perDevice] = await Promise.all([
      this.settings.get('presale_velocity_per_hour'),
      this.settings.get('presale_velocity_per_device_per_hour'),
    ]);
    const userCount = await this.prisma.presalePurchase.count({
      where: { userId, createdAt: { gte: hourAgo } },
    });
    if (userCount >= perUser)
      throw Errors.tooManyRequests(
        3600,
        PRESALE_ERROR_CODES.velocityLimit,
        "Juda ko'p xarid urinishi — keyinroq urinib ko'ring",
      );
    const or: Prisma.PresalePurchaseWhereInput[] = [];
    if (ctx.deviceInstallId) or.push({ deviceInstallId: ctx.deviceInstallId });
    if (ctx.ip) or.push({ ip: ctx.ip });
    if (
      or.length &&
      (await this.prisma.presalePurchase.count({
        where: { createdAt: { gte: hourAgo }, OR: or },
      })) >= perDevice
    ) {
      throw Errors.tooManyRequests(
        3600,
        PRESALE_ERROR_CODES.velocityLimit,
        "Juda ko'p xarid urinishi — keyinroq urinib ko'ring",
      );
    }
    return { presale: p, priceMinor: await this.presales.effectivePriceMinor(p, userId) };
  }

  async assertPayMore(
    p: { allowPayMore: boolean },
    priceMinor: bigint,
    payMoreUzs: number,
  ): Promise<bigint> {
    if (!payMoreUzs) return 0n;
    if (!p.allowPayMore)
      throw Errors.badRequest(
        PRESALE_ERROR_CODES.payMoreDisabled,
        "Bu relizda ko'proq to'lash yoqilmagan",
      );
    const mult = await this.settings.get('presale_pay_more_max_multiplier');
    const extra = BigInt(payMoreUzs) * 100n;
    if (extra > priceMinor * BigInt(mult - 1))
      throw Errors.badRequest(PRESALE_ERROR_CODES.payMoreTooHigh, "Qo'shimcha summa juda katta", {
        maxUzs: minorToNumber((priceMinor * BigInt(mult - 1)) / 100n),
      });
    return extra;
  }

  async checkout(
    userId: string,
    presaleId: string,
    req: PresaleCheckoutRequest,
    ctx: CheckoutCtx,
  ): Promise<PresaleCheckoutResponse> {
    // Kanal: web — doim mahalliy; mobil — platforma sozlamasi bo'yicha (`local` bo'lmasa mahalliy checkout yopiq).
    if (req.platform !== 'web') {
      const cfg = await this.presales.publicConfig();
      if (this.presales.channelFor(req.platform, cfg) !== 'local')
        throw Errors.forbidden(
          "Bu ilovada bu to'lov usuli mavjud emas",
          PRESALE_ERROR_CODES.channelDisabled,
        );
    }
    const { presale, priceMinor } = await this.assertCanBuy(userId, presaleId, ctx);
    const payMore = await this.assertPayMore(presale, priceMinor, req.payMoreUzs);
    const adapter = await this.providers.requireEnabled(req.provider);
    const ttl = await this.settings.get('billing_pending_payment_ttl_minutes');
    const expiresAt = addMinutes(new Date(), ttl).toISOString();
    const amount = priceMinor + payMore;

    const { payment, purchase, stale } = await this.prisma.$transaction(async (tx) => {
      // Avvalgi tugallanmagan urinish — bekor qilinadi (unikal pending indeksi bitta urinishni kafolatlaydi).
      const stale = await tx.presalePurchase.findMany({
        where: { presaleId, userId, status: 'pending' },
        select: { id: true, paymentId: true },
      });
      if (stale.length)
        await tx.presalePurchase.updateMany({
          where: { id: { in: stale.map((s) => s.id) } },
          data: { status: 'canceled' },
        });
      let orderRef = newOrderRef();
      for (
        let i = 0;
        i < 5 && (await tx.payment.findUnique({ where: { orderRef }, select: { id: true } }));
        i++
      )
        orderRef = newOrderRef();
      const payment = await tx.payment.create({
        data: {
          userId,
          subscriptionId: null,
          purpose: 'presale',
          provider: req.provider,
          status: 'pending',
          amountMinor: amount,
          currency: 'UZS',
          orderRef,
          metadata: toJson({
            kind: 'presale',
            presaleId,
            returnTo: req.returnTo,
            expiresAt,
          }) as Prisma.InputJsonValue,
        },
      });
      const purchase = await tx.presalePurchase.create({
        data: {
          presaleId,
          userId,
          status: 'pending',
          provider: req.provider,
          amountMinor: amount,
          basePriceMinor: priceMinor,
          payMoreMinor: payMore,
          paymentId: payment.id,
          deviceInstallId: ctx.deviceInstallId,
          ip: ctx.ip,
        },
      });
      return { payment, purchase, stale };
    });
    for (const s of stale)
      if (s.paymentId)
        await this.payments
          .markCanceled(s.paymentId, 'canceled', { code: 'superseded', message: 'Yangi urinish' })
          .catch(() => undefined);

    const album = await this.prisma.album.findUniqueOrThrow({
      where: { id: presale.albumId },
      select: { title: true },
    });
    let redirectUrl: string;
    try {
      redirectUrl = await adapter.createRedirect({
        payment,
        returnUrl: this.config.returnUrl(req.returnTo, purchase.id, payment.id),
        description: `ZoʻrNavo — erta tinglash: ${album.title}`.slice(0, 120),
        locale: ctx.locale,
        userId,
      });
    } catch (err) {
      await this.payments.markCanceled(payment.id, 'failed', {
        code: 'provider_unavailable',
        message: (err as Error).message,
      });
      throw err;
    }
    await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        metadata: toJson({ ...(payment.metadata as object), redirectUrl }) as Prisma.InputJsonValue,
      },
    });
    return {
      kind: 'redirect',
      purchaseId: purchase.id,
      paymentId: payment.id,
      provider: req.provider,
      redirectUrl,
      amountMinor: minorToNumber(amount),
      currency: 'UZS',
      expiresAt,
    };
  }

  /** Qaytish sahifasi (web/mobil) shu holatni so'raydi. */
  async purchaseStatus(userId: string, purchaseId: string): Promise<PresalePurchaseStatusView> {
    const p = await this.prisma.presalePurchase.findFirst({
      where: { id: purchaseId, userId },
      include: {
        presale: { select: { albumId: true } },
        payment: {
          select: {
            fiscalReceipts: {
              where: { type: 'sale', status: 'issued' },
              select: { qrCodeUrl: true },
              take: 1,
            },
          },
        },
      },
    });
    if (!p) throw Errors.notFound('Xarid topilmadi', PRESALE_ERROR_CODES.notFound);
    return {
      purchaseId: p.id,
      presaleId: p.presaleId,
      albumId: p.presale.albumId,
      status: p.status,
      supporterNumber: p.supporterNumber,
      amountUzs: minorToNumber(p.amountMinor / 100n),
      fiscalReceiptUrl: p.payment?.fiscalReceipts[0]?.qrCodeUrl ?? null,
    };
  }
}
