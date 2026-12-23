import { Module, type OnModuleInit, Optional } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance } from 'fastify';
import { SmsCoreModule } from './sms-core.module';
import { registerSmsWebhookRawBody, SmsWebhookController } from './sms-webhook.controller';

export { SmsCoreModule } from './sms-core.module';

/** API: SMS servislari + provayder webhook'lari (`/webhooks/sms/*`). Worker faqat `SmsCoreModule` ni oladi. */
@Module({
  imports: [SmsCoreModule],
  controllers: [SmsWebhookController],
  exports: [SmsCoreModule],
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
