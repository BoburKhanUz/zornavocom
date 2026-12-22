import { Injectable, Logger } from '@nestjs/common';
import type { BillingProvider, CardBrand } from '@prisma/client';
import { BILLING_ERROR_CODES, type PaymentMethodView } from '@zornavo/shared';
import { Errors } from '../common/errors/app-exception';
import { FieldEncryptionService } from '../common/security/field-encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { BillingConfig } from './billing.config';
import { LIVE_SUBSCRIPTION_STATUSES } from './entitlement.service';
import { ClickMerchantClient } from './providers/click/click-merchant.client';
import { PaymeApiError, PaymeSubscribeClient } from './providers/payme/payme-subscribe.client';
import type { Tx } from './subscription-lifecycle.service';
import { paymentMethodView } from './views';

/** Karta raqami maskasidan brend (BIN): 8600 Uzcard, 9860 Humo, 4 Visa, 5/2 Mastercard, 62 UnionPay, 220 Mir. */
export function brandOf(masked: string): CardBrand {
  const d = masked.replace(/\D/g, '');
  if (d.startsWith('8600') || d.startsWith('5614')) return 'uzcard';
  if (d.startsWith('9860')) return 'humo';
  if (d.startsWith('220')) return 'mir';
  if (d.startsWith('62')) return 'unionpay';
  if (d.startsWith('4')) return 'visa';
  if (/^(5[1-5]|2[2-7])/.test(d)) return 'mastercard';
  return 'other';
}

/**
 * Saqlangan kartalar (rekurrent to'lov uchun). Karta raqami saqlanmaydi: faqat provayder tokeni
 * (`providerTokenEnc`, AES-256-GCM, AAD = userId — boshqa foydalanuvchi qatoriga ko'chirib bo'lmaydi), oxirgi 4 raqam, brend.
 */
@Injectable()
export class PaymentMethodsService {
  private readonly logger = new Logger(PaymentMethodsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FieldEncryptionService,
    private readonly config: BillingConfig,
    private readonly payme: PaymeSubscribeClient,
    private readonly click: ClickMerchantClient,
  ) {}

  async list(userId: string): Promise<PaymentMethodView[]> {
    const rows = await this.prisma.paymentMethod.findMany({ where: { userId, status: 'active' }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] });
    return rows.map(paymentMethodView);
  }

  decryptToken(m: { userId: string; providerTokenEnc: string }): string {
    return this.crypto.decrypt(m.providerTokenEnc, m.userId);
  }

  /** Payme: klientda `cards.create` + `cards.verify` qilingan tokenni serverda `cards.check` bilan tekshirib saqlash. */
  async addPayme(userId: string, token: string, makeDefault: boolean): Promise<PaymentMethodView> {
    if (!this.config.isConfigured('payme')) throw Errors.badRequest(BILLING_ERROR_CODES.providerDisabled, 'Payme sozlanmagan');
    let card;
    try {
      card = await this.payme.checkCard(token);
    } catch (err) {
      if (err instanceof PaymeApiError) throw Errors.badRequest(BILLING_ERROR_CODES.paymentMethodInvalid, 'Karta tokeni yaroqsiz', { providerCode: err.code });
      throw err;
    }
    if (!card.verify || !card.recurrent) throw Errors.badRequest(BILLING_ERROR_CODES.paymentMethodInvalid, 'Karta tasdiqlanmagan yoki rekurrent to\'lovni qo\'llamaydi');
    const [mm, yy] = [card.expire?.slice(0, 2), card.expire?.slice(2, 4)];
    return this.save(userId, 'payme', token, { masked: card.number, expMonth: mm ? Number(mm) : null, expYear: yy ? 2000 + Number(yy) : null }, makeDefault);
  }

  async clickRequest(cardNumber: string, expireDate: string): Promise<{ cardToken: string; phoneMasked: string | null }> {
    this.assertClickTokens();
    const r = await this.click.requestCardToken(cardNumber, expireDate);
    if (r.error_code !== 0 || !r.card_token) throw Errors.badRequest(BILLING_ERROR_CODES.paymentMethodInvalid, 'Karta qabul qilinmadi', { providerCode: r.error_code });
    return { cardToken: r.card_token, phoneMasked: r.phone_number ?? null };
  }

  async clickVerify(userId: string, cardToken: string, smsCode: string, makeDefault: boolean): Promise<PaymentMethodView> {
    this.assertClickTokens();
    const r = await this.click.verifyCardToken(cardToken, smsCode);
    if (r.error_code !== 0) throw Errors.badRequest(BILLING_ERROR_CODES.paymentMethodInvalid, 'SMS kod noto\'g\'ri', { providerCode: r.error_code });
    return this.save(userId, 'click', cardToken, { masked: r.card_number ?? '', expMonth: null, expYear: null }, makeDefault);
  }

  private assertClickTokens(): void {
    if (!this.config.env.CLICK_CARD_TOKENS_ENABLED || !this.config.isConfigured('click')) throw Errors.badRequest(BILLING_ERROR_CODES.cardTokensDisabled, 'Click karta saqlash o\'chirilgan');
  }

  private async save(userId: string, provider: BillingProvider, token: string, card: { masked: string; expMonth: number | null; expYear: number | null }, makeDefault: boolean): Promise<PaymentMethodView> {
    const digits = card.masked.replace(/\D/g, '');
    const m = await this.prisma.$transaction(async (tx) => {
      const hasDefault = await tx.paymentMethod.count({ where: { userId, isDefault: true, status: 'active' } });
      const isDefault = makeDefault || !hasDefault;
      if (isDefault) await tx.paymentMethod.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
      const created = await tx.paymentMethod.create({
        data: {
          userId,
          provider,
          type: 'card',
          providerTokenEnc: this.crypto.encrypt(token, userId),
          brand: brandOf(card.masked),
          last4: digits.length >= 4 ? digits.slice(-4) : null,
          expMonth: card.expMonth,
          expYear: card.expYear,
          isDefault,
        },
      });
      if (isDefault) await this.attachToSubscription(tx, userId, created.id);
      return created;
    });
    return paymentMethodView(m);
  }

  /** Egasining jonli obunasiga kartani ulash (avtomatik uzaytirish yoqiladi, agar bekor qilinmagan bo'lsa). */
  private async attachToSubscription(tx: Tx, userId: string, methodId: string): Promise<void> {
    const sub = await tx.subscription.findFirst({ where: { userId, status: { in: [...LIVE_SUBSCRIPTION_STATUSES] } } });
    if (!sub) return;
    await tx.subscription.update({ where: { id: sub.id }, data: { paymentMethodId: methodId, autoRenew: !sub.cancelAtPeriodEnd } });
  }

  async setDefault(userId: string, id: string): Promise<PaymentMethodView[]> {
    const m = await this.prisma.paymentMethod.findFirst({ where: { id, userId, status: 'active' } });
    if (!m) throw Errors.notFound('Karta topilmadi');
    await this.prisma.$transaction(async (tx) => {
      await tx.paymentMethod.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
      await tx.paymentMethod.update({ where: { id }, data: { isDefault: true } });
      await this.attachToSubscription(tx, userId, id);
    });
    return this.list(userId);
  }

  async remove(userId: string, id: string): Promise<void> {
    const m = await this.prisma.paymentMethod.findFirst({ where: { id, userId, status: 'active' } });
    if (!m) throw Errors.notFound('Karta topilmadi');
    await this.prisma.$transaction(async (tx) => {
      await tx.paymentMethod.update({ where: { id }, data: { status: 'removed', isDefault: false } });
      await tx.subscription.updateMany({ where: { paymentMethodId: id }, data: { paymentMethodId: null, autoRenew: false } });
    });
    // Provayderdagi tokenni ham o'chirishga urinamiz (xato bo'lsa ham karta bizda o'chirilgan).
    try {
      const token = this.decryptToken(m);
      if (m.provider === 'payme') await this.payme.removeCard(token);
      else if (m.provider === 'click') await this.click.deleteCardToken(token);
    } catch (err) {
      this.logger.warn({ err: (err as Error).message, id }, 'Provayder tokeni o\'chirilmadi');
    }
  }
}
