import { Module } from '@nestjs/common';
import { EskizSmsProvider } from './providers/eskiz.provider';
import { MockSmsProvider } from './providers/mock.provider';
import { OnlineGroupSmsProvider } from './providers/onlinegroup.provider';
import { PlaymobileSmsProvider } from './providers/playmobile.provider';
import { SmsService } from './sms.service';
import { SMS_FETCH, SMS_PROVIDER_ADAPTERS, type SmsProviderAdapter } from './sms.types';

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
    SmsService,
  ],
  exports: [SmsService, MockSmsProvider],
})
export class SmsModule {}
