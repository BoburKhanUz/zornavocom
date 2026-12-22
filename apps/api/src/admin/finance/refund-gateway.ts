import { Injectable } from '@nestjs/common';
import type { PaymentRefundPort } from '@zornavo/shared';

/**
 * To'lov qaytarish shlyuzi. To'lov provayderlari moduli (W6) o'z adapterini `onModuleInit` da
 * `refundGateway.register(adapter)` bilan ro'yxatdan o'tkazadi. Adapter yo'q bo'lsa — `NotConfiguredRefundPort`:
 * hech narsa qilmaydi va API `503 NOT_CONFIGURED` qaytaradi (qaytarish yozuvi yaratilmaydi).
 */
@Injectable()
export class RefundGateway {
  private readonly ports: PaymentRefundPort[] = [];

  register(port: PaymentRefundPort): void {
    this.ports.push(port);
  }

  portFor(provider: string): PaymentRefundPort | null {
    return this.ports.find((p) => p.supports(provider)) ?? null;
  }
}

/** No-op adapter (hujjat uchun): hech qaysi provayderni qo'llab-quvvatlamaydi. */
export const NotConfiguredRefundPort: PaymentRefundPort = {
  supports: () => false,
  refund: async () => ({ status: 'failed', error: 'NOT_CONFIGURED' }),
};
