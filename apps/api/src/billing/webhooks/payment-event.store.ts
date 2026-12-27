import { Injectable, Logger } from '@nestjs/common';
import type { BillingProvider, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { PrismaService } from '../../prisma/prisma.service';
import { toJson } from '../core/payment-meta';

const SENSITIVE_KEYS =
  /^(token|card_token|cardToken|card_number|cardNumber|number|expire|expire_date|password|secret)$/i;

/** Xom payload'dan karta/token kabi maydonlarni olib tashlaydi (summa va identifikatorlar qoladi). */
export function scrubPayload(v: unknown, depth = 0): unknown {
  if (depth > 8 || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => scrubPayload(x, depth + 1));
  // Object.fromEntries: `__proto__` kaliti ham oddiy maydon bo'lib yoziladi (prototip almashmaydi).
  return Object.fromEntries(
    Object.entries(v as Record<string, unknown>).map(([k, val]) => [
      k,
      SENSITIVE_KEYS.test(k) ? '[redacted]' : scrubPayload(val, depth + 1),
    ]),
  );
}

/**
 * Provayder callback'larini `payment_events` ga xom holda yozadi (imzo natijasi, IP bilan). Bir xil tana
 * (`sha256(eventType + raw)`) qayta kelsa yangi qator yaratilmaydi — replay/takror aniqlanadi, lekin protokol
 * javobi baribir holat mashinasidan (idempotent) qaytariladi. Saqlash muddati: `billing_raw_payload_retention_days`.
 */
@Injectable()
export class PaymentEventStore {
  private readonly logger = new Logger(PaymentEventStore.name);
  constructor(private readonly prisma: PrismaService) {}

  async record(input: {
    provider: BillingProvider;
    eventType: string;
    raw: string;
    payload: unknown;
    ip: string | null;
    signatureValid: boolean;
  }): Promise<{ id: string; duplicate: boolean }> {
    const externalEventId = createHash('sha256')
      .update(`${input.eventType}\n${input.raw}`)
      .digest('hex');
    const existing = await this.prisma.paymentEvent.findUnique({
      where: { provider_externalEventId: { provider: input.provider, externalEventId } },
    });
    if (existing) return { id: existing.id, duplicate: true };
    try {
      const row = await this.prisma.paymentEvent.create({
        data: {
          provider: input.provider,
          eventType: input.eventType.slice(0, 64),
          externalEventId,
          signatureValid: input.signatureValid,
          payload: (toJson(scrubPayload(input.payload ?? {})) ?? {}) as Prisma.InputJsonValue,
          ip: input.ip && isIP(input.ip) ? input.ip : null,
        },
      });
      return { id: row.id, duplicate: false };
    } catch {
      // Parallel takror: unikal kalit to'qnashdi.
      const again = await this.prisma.paymentEvent.findUnique({
        where: { provider_externalEventId: { provider: input.provider, externalEventId } },
      });
      if (again) return { id: again.id, duplicate: true };
      throw new Error('payment_event yozilmadi');
    }
  }

  async finish(
    id: string,
    result: { paymentId?: string | null; error?: string | null },
  ): Promise<void> {
    await this.prisma.paymentEvent
      .update({
        where: { id },
        data: {
          paymentId: result.paymentId ?? undefined,
          error: result.error ?? null,
          processedAt: new Date(),
        },
      })
      .catch((err) => this.logger.warn({ err, id }, 'payment_event yangilanmadi'));
  }
}
