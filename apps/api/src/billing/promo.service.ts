import { Injectable } from '@nestjs/common';
import type { PlanPrice, PromoCode } from '@prisma/client';
import { BILLING_ERROR_CODES } from '@zornavo/shared';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { isUniqueViolation, type Tx } from './subscription-lifecycle.service';

export interface PromoQuote {
  promo: PromoCode;
  discountMinor: bigint;
  finalAmountMinor: bigint;
  /** trial_days / free_period: to'lovsiz qo'shimcha kunlar. */
  extraDays: number;
  /** To'lovsiz boshlanadi (free_period, trial_days yoki 100% chegirma). */
  noPayment: boolean;
}

/**
 * Promo-kodlar. Poygaga chidamli band qilish (docs/DB.md 2.9):
 * 1) `UPDATE promo_codes SET redeemed_count = redeemed_count + 1 WHERE id = $1 AND (max IS NULL OR count < max)` —
 *    umumiy limit atomar; 0 qator → tugagan;
 * 2) `promo_redemptions (promo_code_id, user_id, redemption_number)` unikal — parallel ikki so'rov bir xil n bilan
 *    to'qnashadi va tranzaksiya (1-qadam bilan birga) bekor bo'ladi.
 * To'lov bekor/muddati o'tsa band qilish bo'shatiladi (`release`).
 */
@Injectable()
export class PromoService {
  constructor(private readonly prisma: PrismaService) {}

  async quote(
    code: string,
    price: PlanPrice,
    userId: string,
    db: Tx | PrismaService = this.prisma,
    now = new Date(),
  ): Promise<PromoQuote> {
    const invalid = (reason: string) =>
      Errors.badRequest(BILLING_ERROR_CODES.promoInvalid, 'Promo-kod yaroqsiz', { reason });
    const promo = await db.promoCode.findUnique({ where: { code: code.toUpperCase() } });
    if (!promo || !promo.isActive) throw invalid('not_found');
    if (promo.validFrom && promo.validFrom > now) throw invalid('not_started');
    if (promo.validTo && promo.validTo <= now) throw invalid('expired');
    if (promo.planIds.length && !promo.planIds.includes(price.planId))
      throw invalid('plan_mismatch');
    if (promo.maxRedemptions !== null && promo.redeemedCount >= promo.maxRedemptions)
      throw Errors.conflict(BILLING_ERROR_CODES.promoExhausted, 'Promo-kod limiti tugagan');
    const used = await db.promoRedemption.count({ where: { promoCodeId: promo.id, userId } });
    if (used >= promo.perUserLimit)
      throw Errors.conflict(
        BILLING_ERROR_CODES.promoAlreadyUsed,
        'Siz bu promo-koddan foydalangansiz',
      );
    if (promo.firstTimeOnly) {
      const had = await db.subscription.count({ where: { userId, status: { not: 'pending' } } });
      if (had) throw invalid('first_time_only');
    }
    const amount = price.amountMinor;
    let discount = 0n;
    let extraDays = 0;
    switch (promo.type) {
      case 'percent_off':
        discount = (amount * BigInt(promo.percentOffBps ?? 0)) / 10_000n;
        break;
      case 'amount_off':
        if ((promo.currency ?? 'UZS') !== price.currency) throw invalid('currency_mismatch');
        discount = (promo.amountOffMinor ?? 0n) > amount ? amount : (promo.amountOffMinor ?? 0n);
        break;
      case 'trial_days':
        extraDays = promo.trialDays ?? 0;
        break;
      case 'free_period':
        extraDays = promo.freePeriodDays ?? 0;
        break;
    }
    const finalAmountMinor = amount - discount;
    return {
      promo,
      discountMinor: discount,
      finalAmountMinor,
      extraDays,
      noPayment:
        promo.type === 'trial_days' || promo.type === 'free_period' || finalAmountMinor === 0n,
    };
  }

  /** Band qilish (tranzaksiya ichida). Qaytaradi: redemption id. */
  async reserve(
    tx: Tx,
    q: PromoQuote,
    userId: string,
    links: { subscriptionId?: string; paymentId?: string } = {},
  ): Promise<string> {
    if (q.promo.firstTimeOnly) await this.assertFirstTimeLocked(tx, userId);
    const updated = await tx.$executeRaw`
      UPDATE promo_codes SET redeemed_count = redeemed_count + 1, updated_at = now()
      WHERE id = ${q.promo.id}::uuid AND is_active
        AND (max_redemptions IS NULL OR redeemed_count < max_redemptions)
        AND (valid_to IS NULL OR valid_to > now())`;
    if (updated === 0)
      throw Errors.conflict(BILLING_ERROR_CODES.promoExhausted, 'Promo-kod limiti tugagan');
    const taken = await tx.promoRedemption.findMany({
      where: { promoCodeId: q.promo.id, userId },
      select: { redemptionNumber: true },
    });
    const set = new Set(taken.map((t) => t.redemptionNumber));
    let n = 1;
    while (set.has(n)) n++;
    if (n > q.promo.perUserLimit)
      throw Errors.conflict(
        BILLING_ERROR_CODES.promoAlreadyUsed,
        'Siz bu promo-koddan foydalangansiz',
      );
    try {
      const r = await tx.promoRedemption.create({
        data: {
          promoCodeId: q.promo.id,
          userId,
          redemptionNumber: n,
          discountMinor: q.discountMinor,
          subscriptionId: links.subscriptionId,
          paymentId: links.paymentId,
        },
      });
      return r.id;
    } catch (err) {
      if (isUniqueViolation(err))
        throw Errors.conflict(
          BILLING_ERROR_CODES.promoAlreadyUsed,
          'Siz bu promo-koddan foydalangansiz',
        );
      throw err;
    }
  }

  /**
   * SEC2-N03: `firstTimeOnly` tekshiruvi poygaga chidamli. Foydalanuvchi bo'yicha tranzaksiya advisory lock'i
   * parallel checkout'larni ketma-ket qiladi; lock ostida qayta tekshiramiz: (1) pending'dan boshqa obuna yo'q,
   * (2) boshqa "faqat birinchi marta" promo band qilinmagan (pending checkout ham hisobga olinadi — bekor bo'lsa
   * `release` yozuvni o'chiradi).
   */
  private async assertFirstTimeLocked(tx: Tx, userId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('promo_first_time'), hashtext(${userId}))`;
    const invalid = () =>
      Errors.badRequest(BILLING_ERROR_CODES.promoInvalid, 'Promo-kod yaroqsiz', {
        reason: 'first_time_only',
      });
    const had = await tx.subscription.count({ where: { userId, status: { not: 'pending' } } });
    if (had) throw invalid();
    const other = await tx.promoRedemption.count({
      where: { userId, promoCode: { firstTimeOnly: true } },
    });
    if (other) throw invalid();
  }

  async link(
    tx: Tx,
    redemptionId: string,
    links: { subscriptionId?: string; paymentId?: string },
  ): Promise<void> {
    await tx.promoRedemption.update({ where: { id: redemptionId }, data: links });
  }

  /** Band qilishni bo'shatish (to'lov amalga oshmadi). */
  async release(tx: Tx, redemptionId: string): Promise<void> {
    const r = await tx.promoRedemption.findUnique({ where: { id: redemptionId } });
    if (!r) return;
    await tx.promoRedemption.delete({ where: { id: r.id } });
    await tx.$executeRaw`UPDATE promo_codes SET redeemed_count = redeemed_count - 1, updated_at = now() WHERE id = ${r.promoCodeId}::uuid AND redeemed_count > 0`;
  }
}
