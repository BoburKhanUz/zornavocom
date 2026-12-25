import { Inject, Injectable, Logger } from '@nestjs/common';
import type { BillingProvider, CardBrand } from '@prisma/client';
import {
  BILLING_ERROR_CODES,
  CARD_BIND_ERROR_CODES,
  type CardBindStartRequest,
  type CardBindStartResponse,
  type CardBindStatusView,
  type PaymentMethodView,
} from '@zornavo/shared';
import type Redis from 'ioredis';
import { randomBytes } from 'node:crypto';
import { Errors } from '../common/errors/app-exception';
import { FieldEncryptionService } from '../common/security/field-encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { BillingConfig } from './billing.config';
import { LIVE_SUBSCRIPTION_STATUSES } from './entitlement.service';
import { ClickMerchantClient } from './providers/click/click-merchant.client';
import { OctoClient, octoBindUrl } from './providers/octo/octo.client';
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

const BIND_TTL_SEC = 3600;
const bindKey = (id: string) => `billing:octo-bind:${id}`;

interface BindSession {
  userId: string;
  makeDefault: boolean;
  status: 'pending' | 'succeeded' | 'failed';
  methodId: string | null;
  failureCode: string | null;
}

function isHttpsOrDevLocal(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:') return true;
    return (
      process.env.NODE_ENV !== 'production' &&
      u.protocol === 'http:' &&
      (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}

const OK_STATUSES = new Set([
  'succeeded',
  'success',
  'successful',
  'ok',
  'active',
  'binded',
  'bound',
  'verified',
]);

/**
 * Octo bind callback tanasini normallashtirish. Maydon nomlari Octo hujjatiga ko'ra (`card_token`, `masked_pan`/
 * `card_mask`, `expire`/`card_expire` MM/YY yoki MMYY), turli versiyalar uchun muqobil nomlar ham qabul qilinadi.
 * To'liq karta raqami kelsa ham saqlanmaydi: faqat oxirgi 4 raqam olinadi.
 */
export function parseBindCallback(
  body: unknown,
): {
  ok: boolean;
  status: string | null;
  token: string | null;
  masked: string | null;
  expMonth: number | null;
  expYear: number | null;
} | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const d = (
    b.data && typeof b.data === 'object' ? (b.data as Record<string, unknown>) : {}
  ) as Record<string, unknown>;
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = b[k] ?? d[k];
      if (typeof v === 'string' && v.length > 0) return v;
      if (typeof v === 'number') return String(v);
    }
    return null;
  };
  const token = pick('card_token', 'cardToken', 'token');
  if (token !== null && (token.length < 8 || token.length > 512)) return null;
  const status = pick('status', 'bind_status')?.toLowerCase().slice(0, 32) ?? null;
  const masked = pick('masked_pan', 'card_mask', 'maskedPan', 'pan_mask', 'card_number');
  const last4 = masked ? masked.replace(/\D/g, '').slice(-4) : null;
  const exp = pick('expire', 'card_expire', 'expiry', 'exp_date');
  let expMonth: number | null = null;
  let expYear: number | null = null;
  const m = exp ? /^(\d{2})\/?(\d{2})$/.exec(exp.trim()) : null;
  if (m) {
    const mm = Number(m[1]);
    if (mm >= 1 && mm <= 12) {
      expMonth = mm;
      expYear = 2000 + Number(m[2]);
    }
  }
  const errorCode = b.error ?? d.error;
  const ok =
    (status === null ? true : OK_STATUSES.has(status)) &&
    (errorCode === undefined || errorCode === 0 || errorCode === '0');
  // Niqob: faqat oxirgi 4 raqam saqlanadi (brendni aniqlash uchun birinchi raqamlar ham kerak — 6 tagacha, PCI ruxsat etadi).
  const digits = masked ? masked.replace(/\D/g, '') : '';
  const bin = digits.length >= 10 ? digits.slice(0, 6) : '';
  return { ok, status, token, masked: last4 ? `${bin}******${last4}` : null, expMonth, expYear };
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
    private readonly octo: OctoClient,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async list(userId: string): Promise<PaymentMethodView[]> {
    const rows = await this.prisma.paymentMethod.findMany({
      where: { userId, status: 'active' },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(paymentMethodView);
  }

  decryptToken(m: { userId: string; providerTokenEnc: string }): string {
    return this.crypto.decrypt(m.providerTokenEnc, m.userId);
  }

  /** Payme: klientda `cards.create` + `cards.verify` qilingan tokenni serverda `cards.check` bilan tekshirib saqlash. */
  async addPayme(userId: string, token: string, makeDefault: boolean): Promise<PaymentMethodView> {
    if (!this.config.isConfigured('payme'))
      throw Errors.badRequest(BILLING_ERROR_CODES.providerDisabled, 'Payme sozlanmagan');
    let card;
    try {
      card = await this.payme.checkCard(token);
    } catch (err) {
      if (err instanceof PaymeApiError)
        throw Errors.badRequest(BILLING_ERROR_CODES.paymentMethodInvalid, 'Karta tokeni yaroqsiz', {
          providerCode: err.code,
        });
      throw err;
    }
    if (!card.verify || !card.recurrent)
      throw Errors.badRequest(
        BILLING_ERROR_CODES.paymentMethodInvalid,
        "Karta tasdiqlanmagan yoki rekurrent to'lovni qo'llamaydi",
      );
    const [mm, yy] = [card.expire?.slice(0, 2), card.expire?.slice(2, 4)];
    return this.save(
      userId,
      'payme',
      token,
      {
        masked: card.number,
        expMonth: mm ? Number(mm) : null,
        expYear: yy ? 2000 + Number(yy) : null,
      },
      makeDefault,
    );
  }

  async clickRequest(
    cardNumber: string,
    expireDate: string,
  ): Promise<{ cardToken: string; phoneMasked: string | null }> {
    this.assertClickTokens();
    const r = await this.click.requestCardToken(cardNumber, expireDate);
    if (r.error_code !== 0 || !r.card_token)
      throw Errors.badRequest(BILLING_ERROR_CODES.paymentMethodInvalid, 'Karta qabul qilinmadi', {
        providerCode: r.error_code,
      });
    return { cardToken: r.card_token, phoneMasked: r.phone_number ?? null };
  }

  async clickVerify(
    userId: string,
    cardToken: string,
    smsCode: string,
    makeDefault: boolean,
  ): Promise<PaymentMethodView> {
    this.assertClickTokens();
    const r = await this.click.verifyCardToken(cardToken, smsCode);
    if (r.error_code !== 0)
      throw Errors.badRequest(BILLING_ERROR_CODES.paymentMethodInvalid, "SMS kod noto'g'ri", {
        providerCode: r.error_code,
      });
    return this.save(
      userId,
      'click',
      cardToken,
      { masked: r.card_number ?? '', expMonth: null, expYear: null },
      makeDefault,
    );
  }

  // ---------- Octo: hosted karta biriktirish (karta raqami bizdan o'tmaydi) ----------

  /**
   * Octo `bind_card` sessiyasini boshlash. `bindId` — 192 bit tasodifiy, bir martalik, Redis'da 1 soat;
   * callback manzili shu ID'ni o'z ichiga oladi (taxmin qilib bo'lmaydi) + Octo IP allowlist.
   */
  async octoBindStart(
    userId: string,
    req: CardBindStartRequest,
    locale: string,
  ): Promise<CardBindStartResponse> {
    if (!this.config.isConfigured('card'))
      throw Errors.badRequest(BILLING_ERROR_CODES.cardTokensDisabled, 'Octo sozlanmagan');
    const bindId = randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + BIND_TTL_SEC * 1000);
    const session: BindSession = {
      userId,
      makeDefault: req.makeDefault,
      status: 'pending',
      methodId: null,
      failureCode: null,
    };
    await this.redis.set(bindKey(bindId), JSON.stringify(session), 'EX', BIND_TTL_SEC);
    const base =
      req.returnTo === 'mobile'
        ? this.config.env.BILLING_MOBILE_RETURN_URL
        : this.config.env.BILLING_WEB_RETURN_URL;
    const returnUrl = `${base}${base.includes('?') ? '&' : '?'}bind=${encodeURIComponent(bindId)}`;
    const apiBase = process.env.API_PUBLIC_URL ?? 'http://localhost:4000';
    let url: string | null = null;
    try {
      const r = await this.octo.bindCard({
        user_data: { user_id: userId },
        return_url: returnUrl,
        bind_notify_url: `${apiBase}/billing/webhooks/octo/bind/${bindId}`,
        language: locale.startsWith('ru') ? 'ru' : locale.startsWith('en') ? 'en' : 'uz',
      });
      url = r.error === 0 ? octoBindUrl(r) : null;
      if (!url) this.logger.warn({ error: r.error, msg: r.errMessage }, 'Octo bind_card xatosi');
    } catch (err) {
      this.logger.warn({ err: (err as Error).message }, "Octo bind_card bilan aloqa yo'q");
    }
    if (!url || !isHttpsOrDevLocal(url)) {
      await this.redis.del(bindKey(bindId));
      throw Errors.serviceUnavailable(
        'PROVIDER_UNAVAILABLE',
        "To'lov tizimi vaqtincha ishlamayapti",
      );
    }
    return { bindId, redirectUrl: url, expiresAt: expiresAt.toISOString() };
  }

  /** Qaytish sahifasi so'raydi. Boshqa foydalanuvchi sessiyasi — 404 (IDOR yo'q). */
  async octoBindStatus(userId: string, bindId: string): Promise<CardBindStatusView> {
    const s = await this.readBind(bindId);
    if (!s || s.userId !== userId)
      throw Errors.notFound(
        'Karta biriktirish sessiyasi topilmadi',
        CARD_BIND_ERROR_CODES.sessionNotFound,
      );
    let method: PaymentMethodView | null = null;
    if (s.methodId) {
      const m = await this.prisma.paymentMethod.findFirst({ where: { id: s.methodId, userId } });
      method = m ? paymentMethodView(m) : null;
    }
    return { bindId, status: s.status, method, failureCode: s.failureCode };
  }

  /**
   * Octo `bind_notify_url` callback'i. Natija: karta tokeni saqlanadi (shifrlangan) yoki sessiya `failed`.
   * Takroriy callback — bir xil javob (idempotent). Karta raqami (PAN) kelmaydi — faqat niqoblangan raqam.
   */
  async octoBindCallback(
    bindId: string,
    body: unknown,
  ): Promise<{ status: number; body: Record<string, unknown>; error?: string }> {
    const s = await this.readBind(bindId);
    if (!s) return { status: 404, body: { error: 'not_found' }, error: 'not_found' };
    if (s.status !== 'pending') return { status: 200, body: { ok: true } };
    const p = parseBindCallback(body);
    if (!p) return { status: 400, body: { error: 'bad_request' }, error: 'bad_request' };
    if (!p.ok || !p.token) {
      await this.writeBind(bindId, { ...s, status: 'failed', failureCode: p.status ?? 'failed' });
      return { status: 200, body: { ok: true } };
    }
    // Bir vaqtning o'zida kelgan ikki callback'dan faqat bittasi saqlaydi.
    const lock = await this.redis.set(`${bindKey(bindId)}:lock`, '1', 'EX', 60, 'NX');
    if (!lock) return { status: 200, body: { ok: true } };
    const view = await this.save(
      s.userId,
      'card',
      p.token,
      { masked: p.masked ?? '', expMonth: p.expMonth, expYear: p.expYear },
      s.makeDefault,
    );
    await this.writeBind(bindId, {
      ...s,
      status: 'succeeded',
      methodId: view.id,
      failureCode: null,
    });
    return { status: 200, body: { ok: true } };
  }

  private async readBind(bindId: string): Promise<BindSession | null> {
    if (!/^[A-Za-z0-9_-]{32}$/.test(bindId)) return null;
    const raw = await this.redis.get(bindKey(bindId));
    return raw ? (JSON.parse(raw) as BindSession) : null;
  }

  private async writeBind(bindId: string, s: BindSession): Promise<void> {
    const ttl = await this.redis.ttl(bindKey(bindId));
    await this.redis.set(bindKey(bindId), JSON.stringify(s), 'EX', ttl > 0 ? ttl : 600);
  }

  private assertClickTokens(): void {
    if (!this.config.env.CLICK_CARD_TOKENS_ENABLED || !this.config.isConfigured('click'))
      throw Errors.badRequest(
        BILLING_ERROR_CODES.cardTokensDisabled,
        "Click karta saqlash o'chirilgan",
      );
  }

  private async save(
    userId: string,
    provider: BillingProvider,
    token: string,
    card: { masked: string; expMonth: number | null; expYear: number | null },
    makeDefault: boolean,
  ): Promise<PaymentMethodView> {
    const digits = card.masked.replace(/\D/g, '');
    const m = await this.prisma.$transaction(async (tx) => {
      const hasDefault = await tx.paymentMethod.count({
        where: { userId, isDefault: true, status: 'active' },
      });
      const isDefault = makeDefault || !hasDefault;
      if (isDefault)
        await tx.paymentMethod.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false },
        });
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
    const sub = await tx.subscription.findFirst({
      where: { userId, status: { in: [...LIVE_SUBSCRIPTION_STATUSES] } },
    });
    if (!sub) return;
    await tx.subscription.update({
      where: { id: sub.id },
      data: { paymentMethodId: methodId, autoRenew: !sub.cancelAtPeriodEnd },
    });
  }

  async setDefault(userId: string, id: string): Promise<PaymentMethodView[]> {
    const m = await this.prisma.paymentMethod.findFirst({
      where: { id, userId, status: 'active' },
    });
    if (!m) throw Errors.notFound('Karta topilmadi');
    await this.prisma.$transaction(async (tx) => {
      await tx.paymentMethod.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      });
      await tx.paymentMethod.update({ where: { id }, data: { isDefault: true } });
      await this.attachToSubscription(tx, userId, id);
    });
    return this.list(userId);
  }

  async remove(userId: string, id: string): Promise<void> {
    const m = await this.prisma.paymentMethod.findFirst({
      where: { id, userId, status: 'active' },
    });
    if (!m) throw Errors.notFound('Karta topilmadi');
    await this.prisma.$transaction(async (tx) => {
      await tx.paymentMethod.update({
        where: { id },
        data: { status: 'removed', isDefault: false },
      });
      await tx.subscription.updateMany({
        where: { paymentMethodId: id },
        data: { paymentMethodId: null, autoRenew: false },
      });
    });
    // Provayderdagi tokenni ham o'chirishga urinamiz (xato bo'lsa ham karta bizda o'chirilgan).
    try {
      const token = this.decryptToken(m);
      if (m.provider === 'payme') await this.payme.removeCard(token);
      else if (m.provider === 'click') await this.click.deleteCardToken(token);
      else if (m.provider === 'card') await this.octo.blockCardToken(token);
    } catch (err) {
      this.logger.warn({ err: (err as Error).message, id }, "Provayder tokeni o'chirilmadi");
    }
  }
}
