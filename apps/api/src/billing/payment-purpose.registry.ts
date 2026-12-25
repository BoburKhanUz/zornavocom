import { Injectable } from '@nestjs/common';
import type { Payment, PaymentPurpose } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { Tx } from './subscription-lifecycle.service';

export type PurposeNotPayableReason =
  | 'not_found'
  | 'not_pending'
  | 'expired'
  | 'already_paid'
  | 'subscription_gone'
  | 'already_premium';

/**
 * Obunadan boshqa maqsaddagi to'lovlar (`payments.purpose`, masalan `presale`) uchun kengaytma nuqtasi.
 * Provayder protokollari (Payme, Click, Uzum, Octo) va holat mashinasi (`PaymentsService`) bitta joyda qoladi;
 * maqsadga xos mantiq (xaridni ochish, qaytarishda yopish) shu handler orqali chaqiriladi. Handler o'z modulida
 * `onModuleInit` da `PaymentPurposeRegistry.register()` qiladi (billing → presale bog'liqligi yo'q, sikl yo'q).
 */
export interface PaymentPurposeHandler {
  readonly purpose: Exclude<PaymentPurpose, 'subscription'>;
  /** To'lovni qabul qilish mumkinmi (Payme CheckPerform, Click prepare, Uzum check). null — mumkin. */
  notPayableReason(
    payment: Payment,
    now: Date,
    db: Tx | PrismaService,
  ): Promise<PurposeNotPayableReason | null>;
  /** Pul yechildi (to'lov qatori qulflangan tranzaksiya ichida). */
  onSucceeded(tx: Tx, payment: Payment): Promise<{ affectedUserIds: string[] }>;
  /** Kutilayotgan to'lov bekor bo'ldi / muddati o'tdi. */
  onCanceled(tx: Tx, payment: Payment): Promise<void>;
  /** Qaytarish qo'llandi (to'liq yoki qisman). */
  onRefunded(
    tx: Tx,
    payment: Payment,
    input: { amountMinor: bigint; full: boolean; reason: string },
  ): Promise<{ affectedUserIds: string[] }>;
}

@Injectable()
export class PaymentPurposeRegistry {
  private readonly handlers = new Map<string, PaymentPurposeHandler>();

  register(handler: PaymentPurposeHandler): void {
    this.handlers.set(handler.purpose, handler);
  }

  get(purpose: PaymentPurpose): PaymentPurposeHandler | undefined {
    return purpose === 'subscription' ? undefined : this.handlers.get(purpose);
  }
}
