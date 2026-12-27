import { Injectable } from '@nestjs/common';
import type { CheckoutProvider } from '@zornavo/shared';
import { BILLING_ERROR_CODES } from '@zornavo/shared';
import { Errors } from '../../common/errors/app-exception';
import { SettingsService } from '../../settings/settings.service';
import { ClickAdapter, OctoAdapter, PaymeAdapter, UzumAdapter } from './adapters';
import type { PaymentProviderAdapter } from './provider.types';

/** Provayder adapterlari ro'yxati. Checkout'da faqat sozlangan (env) VA yoqilgan (`billing_enabled_providers`) provayderlar. */
@Injectable()
export class ProviderRegistry {
  private readonly map: Map<CheckoutProvider, PaymentProviderAdapter>;

  constructor(
    payme: PaymeAdapter,
    click: ClickAdapter,
    uzum: UzumAdapter,
    octo: OctoAdapter,
    private readonly settings: SettingsService,
  ) {
    this.map = new Map<CheckoutProvider, PaymentProviderAdapter>([
      ['payme', payme],
      ['click', click],
      ['uzum', uzum],
      ['card', octo],
    ]);
  }

  /** Test va sandbox uchun adapterni almashtirish. */
  override(provider: CheckoutProvider, adapter: PaymentProviderAdapter): void {
    this.map.set(provider, adapter);
  }

  get(provider: string): PaymentProviderAdapter | undefined {
    return this.map.get(provider as CheckoutProvider);
  }

  async enabled(): Promise<CheckoutProvider[]> {
    const list = await this.settings.get('billing_enabled_providers');
    return list.filter((p) => this.map.get(p)?.isConfigured());
  }

  async requireEnabled(provider: CheckoutProvider): Promise<PaymentProviderAdapter> {
    const a = this.map.get(provider);
    if (!a || !(await this.enabled()).includes(provider))
      throw Errors.badRequest(
        BILLING_ERROR_CODES.providerDisabled,
        "Bu to'lov usuli hozir mavjud emas",
      );
    return a;
  }
}
