import { Module } from '@nestjs/common';
import { EskizSmsProvider } from './providers/eskiz.provider';
import { MockSmsProvider } from './providers/mock.provider';
import { OnlineGroupSmsProvider } from './providers/onlinegroup.provider';
import { PlaymobileSmsProvider } from './providers/playmobile.provider';
import { SmsDeliveryService } from './sms-delivery.service';
import { SmsMetrics } from './sms-metrics';
import { SmsService } from './sms.service';
import { SMS_FETCH, SMS_PROVIDER_ADAPTERS, type SmsProviderAdapter } from './sms.types';

/**
 * SMS servislari (controller'siz): API `SmsModule` ham, worker ham shu modulni import qiladi.
 * Alohida faylda: worker webhook controller'ini (va uning `@nestjs/swagger`/`@nestjs/throttler` kabi faqat API
 * bog'liqliklarini) yuklamasligi kerak — worker prod image'ida ular yo'q (`worker-import-graph.spec.ts`).
 */
@Module({
  providers: [
    { provide: SMS_FETCH, useValue: (...args: Parameters<typeof fetch>) => fetch(...args) },
    EskizSmsProvider,
    PlaymobileSmsProvider,
    OnlineGroupSmsProvider,
    MockSmsProvider,
    {
      provide: SMS_PROVIDER_ADAPTERS,
      inject: [EskizSmsProvider, PlaymobileSmsProvider, OnlineGroupSmsProvider, MockSmsProvider],
      useFactory: (...adapters: SmsProviderAdapter[]) => adapters,
    },
    SmsMetrics,
    SmsService,
    SmsDeliveryService,
  ],
  exports: [SmsService, SmsDeliveryService, MockSmsProvider, SmsMetrics],
})
export class SmsCoreModule {}
