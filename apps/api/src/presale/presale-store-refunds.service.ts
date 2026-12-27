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
import {
  PresaleRefundService,
  refundNotificationKey,
  type PresaleRestoreOutcome,
} from './presale-refund.service';
import { PresaleConfig } from './presale.config';
import { AppleAppStoreClient, AppleVerificationError } from './store/apple-app-store.client';
import { GooglePlayClient } from './store/google-play.client';
import {
  GooglePushAuthError,
  GooglePushAuthVerifier,
  parseDeveloperNotification,
} from './store/google-rtdn';

type StoreProvider = Extract<BillingProvider, 'app_store' | 'google_play'>;
/** `stale` — xaridga undan keyingi hodisa (masalan REFUND_REVERSED yoki admin tiklashi) allaqachon qo'llangan. */
export type StoreRefundOutcome = 'refunded' | 'skipped' | 'not_found' | 'stale';
export type StoreNotificationResult = {
  status: 'processed' | 'ignored' | 'duplicate';
  outcome?: StoreRefundOutcome | PresaleRestoreOutcome | 'not_found';
};

const HOUR = 3_600_000;
/** Apple bildirishnomalari: kirishni yopadiganlari. */
const APPLE_REVOKING = new Set(['REFUND', 'REVOKE']);
/** Apple qaytarishni bekor qildi — kirish avtomatik qayta ochiladi (`PresaleRefundService.restore`). */
const APPLE_RESTORING = new Set(['REFUND_REVERSED']);

/**
 * Do'kon tomonidan qaytarilgan presale xaridlari (App Store / Google Play) — avtomatik qayta ishlash:
 * - App Store Server Notifications V2 (`REFUND`, `REVOKE`) — imzolangan JWS, Apple Root CA zanjiri;
 * - Google Play RTDN (`voidedPurchaseNotification`) — Pub/Sub authenticated push (Google OIDC JWT);
 * - zaxira: worker har soat `voidedpurchases` ro'yxatini so'raydi (RTDN yo'qolsa ham qaytarish ushlanadi).
 * Natija: xarid `refunded` (kirish darhol yopiladi — kirish faqat `status = paid`), to'lov `refunded`, ledger teskari
 * yozuvlari (`refund`, `refund_commission`, `refund_store_fee`; idempotent), foydalanuvchiga bildirishnoma, audit.
 * Hamma bosqich idempotent: bir xil hodisa qayta kelsa yoki RTDN va polling ikkalasi ushlasa — bitta qaytarish.
 * Apple `REFUND_REVERSED` — xarid avtomatik tiklanadi (ledger teskari yozuvi, bildirishnoma). Navbatsiz kelgan hodisalar:
 * har hodisaning do'kon vaqti (Apple `signedDate`, Google `eventTimeMillis`/`voidedTimeMillis`) xaridning
 * `storeEventAt` bilan solishtiriladi — eskisi e'tiborsiz (`stale`). Google qaytarishni bekor qilishni signal qilmaydi
 * (docs/PRESALE.md) — u yerda faqat admin tiklashi (to'rt ko'z).
 */
@Injectable()
export class PresaleStoreRefundsService {
  private readonly logger = new Logger(PresaleStoreRefundsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: PresaleLedgerService,
    private readonly refunds: PresaleRefundService,
    private readonly entitlements: BillingEntitlementService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly events: PaymentEventStore,
    private readonly config: PresaleConfig,
    private readonly apple: AppleAppStoreClient,
    private readonly google: GooglePlayClient,
    private readonly pushAuth: GooglePushAuthVerifier,
  ) {}

  /**
   * Do'kon tranzaksiyasi (Apple `transactionId` / Google `orderId`) bo'yicha xaridni qaytarilgan deb belgilaydi.
   * `at` — qaytarish vaqti (`refundedAt`); `eventAt` — do'kon hodisasi vaqti (tartib himoyasi uchun; standart `at`).
   */
  async applyStoreRefund(input: {
    provider: StoreProvider;
    transactionId: string;
    source: string;
    reason: string;
    at?: Date;
    eventAt?: Date;
  }): Promise<StoreRefundOutcome> {
    const p = await this.prisma.presalePurchase.findFirst({
      where: { provider: input.provider, storeTransactionId: input.transactionId },
      include: { presale: { select: { album: { select: { title: true } } } } },
    });
    if (!p) return 'not_found';
    if (p.status === 'refunded' || p.refundState === 'refunded') return 'skipped';
    const at = input.at ?? new Date();
    const eventAt = input.eventAt ?? at;
    const reason = input.reason.slice(0, 500);
    const changed = await this.prisma.$transaction(
      async (tx): Promise<'refunded' | 'skipped' | 'stale'> => {
        // Qulf: bir vaqtda kelgan REFUND va REFUND_REVERSED (yoki admin tiklashi) ketma-ket qo'llanadi.
        await tx.$queryRaw`SELECT id FROM presale_purchases WHERE id = ${p.id}::uuid FOR UPDATE`;
        const cur = await tx.presalePurchase.findUniqueOrThrow({ where: { id: p.id } });
        if (cur.status === 'refunded' || cur.refundState === 'refunded') return 'skipped';
        if (cur.storeEventAt && eventAt <= cur.storeEventAt) return 'stale';
        await tx.presalePurchase.update({
          where: { id: p.id },
          data: {
            status: 'refunded',
            refundState: 'refunded',
            refundedAt: at,
            refundReason: cur.refundReason ?? reason,
            storeEventAt: eventAt,
          },
        });
        if (p.paymentId) {
          const pay = await tx.payment.findUnique({
            where: { id: p.paymentId },
            select: { amountMinor: true },
          });
          if (pay)
            await tx.payment.update({
              where: { id: p.paymentId },
              data: { status: 'refunded', refundedMinor: pay.amountMinor },
            });
        }
        // Admin avval "qaytarish" bosgan bo'lsa (manual_required) ledger allaqachon teskari — skipDuplicates.
        await this.ledger.recordRefund(tx, p.id);
        return 'refunded';
      },
    );
    if (changed === 'stale') {
      this.logger.warn(
        { purchaseId: p.id, provider: input.provider, source: input.source, eventAt },
        "Eski qaytarish hodisasi — xarid keyinroq tiklangan, e'tiborsiz",
      );
      return 'stale';
    }
    if (!changed) return 'skipped';
    await this.audit.log({
      action: 'presale.store_refund',
      entityType: 'presale_purchase',
      entityId: p.id,
      meta: {
        provider: input.provider,
        transactionId: input.transactionId,
        source: input.source,
        reason,
      },
    });
    if (p.userId) {
      await this.entitlements.invalidate([p.userId]).catch(() => undefined);
      await this.notifications
        .notify(p.userId, {
          type: 'payment',
          titleKey: 'notifications.presale.refund',
          params: { title: p.presale.album.title },
          data: { link: '/premium/history', purchaseId: p.id },
          dedupeKey: refundNotificationKey(p),
        })
        .catch(() => undefined);
    }
    this.logger.log(
      { purchaseId: p.id, provider: input.provider, source: input.source },
      "Do'kon qaytarishi qayd etildi",
    );
    return 'refunded';
  }

  /** POST /presales/store/apple/notifications — `{ signedPayload }`. */
  async handleAppleNotification(
    signedPayload: string,
    ip: string | null,
  ): Promise<StoreNotificationResult> {
    if (!this.config.appleConfigured)
      throw Errors.serviceUnavailable(
        PRESALE_ERROR_CODES.storeNotConfigured,
        'App Store sozlanmagan',
      );
    let n;
    try {
      n = this.apple.verifyNotification(signedPayload);
    } catch (err) {
      if (err instanceof AppleVerificationError) {
        await this.events
          .record({
            provider: 'app_store',
            eventType: 'app_store.invalid',
            raw: signedPayload,
            payload: { reason: err.reason },
            ip,
            signatureValid: false,
          })
          .catch(() => undefined);
        throw Errors.badRequest(
          PRESALE_ERROR_CODES.storeVerificationFailed,
          'App Store bildirishnomasi tasdiqlanmadi',
          { reason: err.reason },
        );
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
    const restoring = APPLE_RESTORING.has(n.notificationType);
    if ((!APPLE_REVOKING.has(n.notificationType) && !restoring) || !n.transaction) {
      await this.events.finish(ev.id, {});
      return { status: 'ignored' };
    }
    // Tartib: Apple imzolagan `signedDate` (bildirishnoma yaratilgan vaqt) — qayta yuborishda ham o'zgarmaydi.
    const eventAt = new Date(n.signedDate ?? n.transaction.revocationDate ?? Date.now());
    const transactionId =
      (await this.appleTransactionIdOf(n.transaction)) ?? n.transaction.transactionId;
    let outcome: StoreNotificationResult['outcome'];
    if (restoring) {
      const p = await this.prisma.presalePurchase.findFirst({
        where: { provider: 'app_store', storeTransactionId: transactionId },
        select: { id: true },
      });
      outcome = p
        ? await this.refunds.restore(p.id, {
            source: 'app_store_notification',
            reason: 'app_store:refund_reversed',
            eventAt,
            meta: { transactionId, notificationUUID: n.notificationUUID },
          })
        : 'not_found';
    } else {
      outcome = await this.applyStoreRefund({
        provider: 'app_store',
        transactionId,
        source: 'app_store_notification',
        reason: `app_store:${n.notificationType.toLowerCase()}${n.transaction.revocationReason !== undefined ? `:${n.transaction.revocationReason}` : ''}`,
        at: n.transaction.revocationDate ? new Date(n.transaction.revocationDate) : undefined,
        eventAt,
      });
    }
    const pay = await this.paymentIdOf('app_store', transactionId);
    const error =
      outcome === 'not_found'
        ? 'purchase_not_found'
        : outcome === 'stale'
          ? 'stale_event'
          : outcome === 'conflict'
            ? 'restore_conflict'
            : outcome === 'not_restorable'
              ? 'not_restorable'
              : null;
    await this.events.finish(ev.id, { paymentId: pay, error });
    return { status: 'processed', outcome };
  }

  /** Apple: xarid `transactionId` bo'yicha saqlangan; topilmasa `originalTransactionId` bilan (consumable'da odatda teng). */
  private async appleTransactionIdOf(t: {
    transactionId: string;
    originalTransactionId?: string;
  }): Promise<string | null> {
    const ids = [
      t.transactionId,
      ...(t.originalTransactionId && t.originalTransactionId !== t.transactionId
        ? [t.originalTransactionId]
        : []),
    ];
    const rows = await this.prisma.presalePurchase.findMany({
      where: { provider: 'app_store', storeTransactionId: { in: ids } },
      select: { storeTransactionId: true },
    });
    return ids.find((id) => rows.some((r) => r.storeTransactionId === id)) ?? null;
  }

  /** POST /presales/store/google/rtdn — Pub/Sub push (`Authorization: Bearer <OIDC>`). */
  async handleGoogleRtdn(
    authorization: string | undefined,
    body: unknown,
    ip: string | null,
  ): Promise<StoreNotificationResult> {
    if (!this.config.googleRtdnConfigured)
      throw Errors.serviceUnavailable(
        PRESALE_ERROR_CODES.storeNotConfigured,
        'Google Play RTDN sozlanmagan',
      );
    try {
      await this.pushAuth.verify(authorization);
    } catch (err) {
      if (err instanceof GooglePushAuthError) {
        this.logger.warn({ reason: err.reason, ip }, 'RTDN push rad etildi');
        throw Errors.unauthorized(
          'Pub/Sub push tasdiqlanmadi',
          PRESALE_ERROR_CODES.storeVerificationFailed,
        );
      }
      throw err;
    }
    const parsed = parseDeveloperNotification(body);
    // Yaroqsiz xabar — 200 (Pub/Sub uni qayta-qayta yubormasin), lekin qayd etiladi.
    if (!parsed) {
      await this.events
        .record({
          provider: 'google_play',
          eventType: 'google_play.invalid',
          raw: JSON.stringify(body ?? null),
          payload: body ?? {},
          ip,
          signatureValid: true,
        })
        .catch(() => undefined);
      return { status: 'ignored' };
    }
    const n = parsed.notification;
    const kind = n.voidedPurchaseNotification
      ? 'voided'
      : n.oneTimeProductNotification
        ? 'one_time'
        : n.subscriptionNotification
          ? 'subscription'
          : n.testNotification
            ? 'test'
            : 'other';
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
    await this.events.finish(ev.id, {
      paymentId: pay,
      error:
        outcome === 'not_found' ? 'purchase_not_found' : outcome === 'stale' ? 'stale_event' : null,
    });
    return { status: 'processed', outcome };
  }

  /**
   * Worker zaxirasi: `voidedpurchases` (oxirgi `GOOGLE_PLAY_VOIDED_LOOKBACK_HOURS` soat). Google sozlanmagan bo'lsa — o'tkaziladi.
   */
  async pollGoogleVoided(
    now = new Date(),
  ): Promise<{ skipped?: true; checked: number; refunded: number }> {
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
        // Vaqtsiz element (API'da kutilmaydi) — oraliq boshi: admin tiklagan xaridni qayta yopib qo'ymaslik uchun.
        eventAt: new Date(v.voidedTimeMillis ? Number(v.voidedTimeMillis) : start),
      });
      if (outcome === 'refunded') refunded++;
    }
    return { checked: items.length, refunded };
  }

  private async paymentIdOf(
    provider: StoreProvider,
    transactionId: string,
  ): Promise<string | null> {
    const p = await this.prisma.presalePurchase.findFirst({
      where: { provider, storeTransactionId: transactionId },
      select: { paymentId: true },
    });
    return p?.paymentId ?? null;
  }
}
