import { Injectable, Logger } from '@nestjs/common';
import type { BillingProvider } from '@prisma/client';
import { PRESALE_ERROR_CODES } from '@zornavo/shared';
import { AuditService } from '../audit/audit.service';
import { BillingEntitlementService } from '../billing/entitlement.service';
import { PaymentEventStore } from '../billing/webhooks/payment-event.store';
import { Errors } from '../common/errors/app-exception';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { PresaleLedgerService } from './presale-ledger.service';
import { PresaleConfig } from './presale.config';
import { AppleAppStoreClient, AppleVerificationError } from './store/apple-app-store.client';
import { GooglePlayClient } from './store/google-play.client';
import { GooglePushAuthError, GooglePushAuthVerifier, parseDeveloperNotification } from './store/google-rtdn';

type StoreProvider = Extract<BillingProvider, 'app_store' | 'google_play'>;
export type StoreRefundOutcome = 'refunded' | 'skipped' | 'not_found';
export type StoreNotificationResult = { status: 'processed' | 'ignored' | 'duplicate'; outcome?: StoreRefundOutcome };

const HOUR = 3_600_000;
/** Apple bildirishnomalari: kirishni yopadiganlari. REFUND_REVERSED — avtomatik qayta ochilmaydi (admin ko'radi). */
const APPLE_REVOKING = new Set(['REFUND', 'REVOKE']);

/**
 * Do'kon tomonidan qaytarilgan presale xaridlari (App Store / Google Play) — avtomatik qayta ishlash:
 * - App Store Server Notifications V2 (`REFUND`, `REVOKE`) — imzolangan JWS, Apple Root CA zanjiri;
 * - Google Play RTDN (`voidedPurchaseNotification`) — Pub/Sub authenticated push (Google OIDC JWT);
 * - zaxira: worker har soat `voidedpurchases` ro'yxatini so'raydi (RTDN yo'qolsa ham qaytarish ushlanadi).
 * Natija: xarid `refunded` (kirish darhol yopiladi — kirish faqat `status = paid`), to'lov `refunded`, ledger teskari
 * yozuvlari (`refund`, `refund_commission`, `refund_store_fee`; idempotent), foydalanuvchiga bildirishnoma, audit.
 * Hamma bosqich idempotent: bir xil hodisa qayta kelsa yoki RTDN va polling ikkalasi ushlasa — bitta qaytarish.
 */
@Injectable()
export class PresaleStoreRefundsService {
  private readonly logger = new Logger(PresaleStoreRefundsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: PresaleLedgerService,
    private readonly entitlements: BillingEntitlementService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly events: PaymentEventStore,
    private readonly config: PresaleConfig,
    private readonly apple: AppleAppStoreClient,
    private readonly google: GooglePlayClient,
    private readonly pushAuth: GooglePushAuthVerifier,
  ) {}

  /** Do'kon tranzaksiyasi (Apple `transactionId` / Google `orderId`) bo'yicha xaridni qaytarilgan deb belgilaydi. */
  async applyStoreRefund(input: { provider: StoreProvider; transactionId: string; source: string; reason: string; at?: Date }): Promise<StoreRefundOutcome> {
    const p = await this.prisma.presalePurchase.findFirst({
      where: { provider: input.provider, storeTransactionId: input.transactionId },
      include: { presale: { select: { album: { select: { title: true } } } } },
    });
    if (!p) return 'not_found';
    if (p.status === 'refunded' || p.refundState === 'refunded') return 'skipped';
    const at = input.at ?? new Date();
    const reason = input.reason.slice(0, 500);
    const changed = await this.prisma.$transaction(async (tx) => {
      const n = await tx.presalePurchase.updateMany({
        where: { id: p.id, status: { not: 'refunded' } },
        data: { status: 'refunded', refundState: 'refunded', refundedAt: at, refundReason: p.refundReason ?? reason },
      });
      if (!n.count) return false;
      if (p.paymentId) {
        const pay = await tx.payment.findUnique({ where: { id: p.paymentId }, select: { amountMinor: true } });
        if (pay) await tx.payment.update({ where: { id: p.paymentId }, data: { status: 'refunded', refundedMinor: pay.amountMinor } });
      }
      // Admin avval "qaytarish" bosgan bo'lsa (manual_required) ledger allaqachon teskari — skipDuplicates.
      await this.ledger.recordRefund(tx, p.id);
      return true;
    });
    if (!changed) return 'skipped';
    await this.audit.log({ action: 'presale.store_refund', entityType: 'presale_purchase', entityId: p.id, meta: { provider: input.provider, transactionId: input.transactionId, source: input.source, reason } });
    if (p.userId) {
      await this.entitlements.invalidate([p.userId]).catch(() => undefined);
      await this.notifications
        .notify(p.userId, {
          type: 'payment',
          titleKey: 'notifications.presale.refund',
          params: { title: p.presale.album.title },
          data: { link: '/premium/history', purchaseId: p.id },
          dedupeKey: `presale-refund:${p.id}`,
        })
        .catch(() => undefined);
    }
    this.logger.log({ purchaseId: p.id, provider: input.provider, source: input.source }, 'Do\'kon qaytarishi qayd etildi');
    return 'refunded';
  }

  /** POST /presales/store/apple/notifications — `{ signedPayload }`. */
  async handleAppleNotification(signedPayload: string, ip: string | null): Promise<StoreNotificationResult> {
    if (!this.config.appleConfigured) throw Errors.serviceUnavailable(PRESALE_ERROR_CODES.storeNotConfigured, 'App Store sozlanmagan');
    let n;
    try {
      n = this.apple.verifyNotification(signedPayload);
    } catch (err) {
      if (err instanceof AppleVerificationError) {
        await this.events.record({ provider: 'app_store', eventType: 'app_store.invalid', raw: signedPayload, payload: { reason: err.reason }, ip, signatureValid: false }).catch(() => undefined);
        throw Errors.badRequest(PRESALE_ERROR_CODES.storeVerificationFailed, 'App Store bildirishnomasi tasdiqlanmadi', { reason: err.reason });
      }
      throw err;
    }
    const ev = await this.events.record({
      provider: 'app_store',
      eventType: `app_store.${n.notificationType}${n.subtype ? `.${n.subtype}` : ''}`,
      raw: n.notificationUUID,
      payload: { ...n, transaction: n.transaction ? { ...n.transaction } : null },
      ip,
      signatureValid: true,
    });
    if (ev.duplicate) return { status: 'duplicate' };
    if (!APPLE_REVOKING.has(n.notificationType) || !n.transaction) {
      await this.events.finish(ev.id, {});
      return { status: 'ignored' };
    }
    const outcome = await this.applyStoreRefund({
      provider: 'app_store',
      transactionId: n.transaction.transactionId,
      source: 'app_store_notification',
      reason: `app_store:${n.notificationType.toLowerCase()}${n.transaction.revocationReason !== undefined ? `:${n.transaction.revocationReason}` : ''}`,
      at: n.transaction.revocationDate ? new Date(n.transaction.revocationDate) : undefined,
    });
    const pay = await this.paymentIdOf('app_store', n.transaction.transactionId);
    await this.events.finish(ev.id, { paymentId: pay, error: outcome === 'not_found' ? 'purchase_not_found' : null });
    return { status: 'processed', outcome };
  }

  /** POST /presales/store/google/rtdn — Pub/Sub push (`Authorization: Bearer <OIDC>`). */
  async handleGoogleRtdn(authorization: string | undefined, body: unknown, ip: string | null): Promise<StoreNotificationResult> {
    if (!this.config.googleRtdnConfigured) throw Errors.serviceUnavailable(PRESALE_ERROR_CODES.storeNotConfigured, 'Google Play RTDN sozlanmagan');
    try {
      await this.pushAuth.verify(authorization);
    } catch (err) {
      if (err instanceof GooglePushAuthError) {
        this.logger.warn({ reason: err.reason, ip }, 'RTDN push rad etildi');
        throw Errors.unauthorized('Pub/Sub push tasdiqlanmadi', PRESALE_ERROR_CODES.storeVerificationFailed);
      }
      throw err;
    }
    const parsed = parseDeveloperNotification(body);
    // Yaroqsiz xabar — 200 (Pub/Sub uni qayta-qayta yubormasin), lekin qayd etiladi.
    if (!parsed) {
      await this.events.record({ provider: 'google_play', eventType: 'google_play.invalid', raw: JSON.stringify(body ?? null), payload: body ?? {}, ip, signatureValid: true }).catch(() => undefined);
      return { status: 'ignored' };
    }
    const n = parsed.notification;
    const kind = n.voidedPurchaseNotification ? 'voided' : n.oneTimeProductNotification ? 'one_time' : n.subscriptionNotification ? 'subscription' : n.testNotification ? 'test' : 'other';
    const ev = await this.events.record({
      provider: 'google_play',
      eventType: `google_play.${kind}`,
      raw: parsed.messageId ?? JSON.stringify(n),
      payload: n,
      ip,
      signatureValid: true,
    });
    if (ev.duplicate) return { status: 'duplicate' };
    if (n.packageName !== this.config.env.GOOGLE_PLAY_PACKAGE_NAME) {
      await this.events.finish(ev.id, { error: 'package_mismatch' });
      return { status: 'ignored' };
    }
    const v = n.voidedPurchaseNotification;
    if (!v) {
      await this.events.finish(ev.id, {});
      return { status: 'ignored' };
    }
    const outcome = await this.applyStoreRefund({
      provider: 'google_play',
      transactionId: v.orderId,
      source: 'google_play_rtdn',
      reason: `google_play:voided${v.refundType ? `:refund_type_${v.refundType}` : ''}`,
      at: n.eventTimeMillis ? new Date(Number(n.eventTimeMillis)) : undefined,
    });
    const pay = await this.paymentIdOf('google_play', v.orderId);
    await this.events.finish(ev.id, { paymentId: pay, error: outcome === 'not_found' ? 'purchase_not_found' : null });
    return { status: 'processed', outcome };
  }

  /**
   * Worker zaxirasi: `voidedpurchases` (oxirgi `GOOGLE_PLAY_VOIDED_LOOKBACK_HOURS` soat). Google sozlanmagan bo'lsa — o'tkaziladi.
   */
  async pollGoogleVoided(now = new Date()): Promise<{ skipped?: true; checked: number; refunded: number }> {
    if (!this.config.googleConfigured) return { skipped: true, checked: 0, refunded: 0 };
    const start = now.getTime() - this.config.env.GOOGLE_PLAY_VOIDED_LOOKBACK_HOURS * HOUR;
    const items = await this.google.listVoided(start, now.getTime());
    let refunded = 0;
    for (const v of items) {
      if (!v.orderId) continue;
      const outcome = await this.applyStoreRefund({
        provider: 'google_play',
        transactionId: v.orderId,
        source: 'google_play_voided_poll',
        reason: `google_play:voided${v.voidedReason !== undefined ? `:reason_${v.voidedReason}` : ''}`,
        at: v.voidedTimeMillis ? new Date(Number(v.voidedTimeMillis)) : undefined,
      });
      if (outcome === 'refunded') refunded++;
    }
    return { checked: items.length, refunded };
  }

  private async paymentIdOf(provider: StoreProvider, transactionId: string): Promise<string | null> {
    const p = await this.prisma.presalePurchase.findFirst({ where: { provider, storeTransactionId: transactionId }, select: { paymentId: true } });
    return p?.paymentId ?? null;
  }
}
