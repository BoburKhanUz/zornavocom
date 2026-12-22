import { Global, Module } from '@nestjs/common';
import { MetricsService } from '../../../api/src/metrics/metrics.service';
import { SettingsService } from '../../../api/src/settings/settings.service';

/**
 * API'ning global servislari (API'da SettingsModule/MetricsModule global, lekin ularning controller'lari bor —
 * worker'da faqat servislar kerak). SmsModule kabi API modullari shularni kutadi.
 */
@Global()
@Module({ providers: [SettingsService, MetricsService], exports: [SettingsService, MetricsService] })
export class ApiSharedModule {}
