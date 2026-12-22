import { Module, type OnModuleInit, Optional } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance } from 'fastify';
import { EskizSmsProvider } from './providers/eskiz.provider';
import { MockSmsProvider } from './providers/mock.provider';
import { OnlineGroupSmsProvider } from './providers/onlinegroup.provider';
import { PlaymobileSmsProvider } from './providers/playmobile.provider';
import { SmsDeliveryService } from './sms-delivery.service';
import { SmsMetrics } from './sms-metrics';
import { registerSmsWebhookRawBody, SmsWebhookController } from './sms-webhook.controller';
import { SmsService } from './sms.service';
import { SMS_FETCH, SMS_PROVIDER_ADAPTERS, type SmsProviderAdapter } from './sms.types';

@Module({
  controllers: [SmsWebhookController],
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
  exports: [SmsService, SmsDeliveryService, MockSmsProvider],
})
export class SmsModule implements OnModuleInit {
  constructor(@Optional() private readonly adapterHost?: HttpAdapterHost) {}

  /** Webhook imzosi uchun xom tana (faqat webhook yo'lida). Fastify `ready` dan oldin ro'yxatdan o'tadi. */
  onModuleInit(): void {
    const adapter = this.adapterHost?.httpAdapter;
    if (!adapter || adapter.getType() !== 'fastify') return;
    registerSmsWebhookRawBody(adapter.getInstance<FastifyInstance>());
  }
}
