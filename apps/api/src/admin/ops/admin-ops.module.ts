import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuditModule } from '../../audit/audit.module';
import { BillingModule } from '../../billing/billing.module';
import { MediaModule } from '../../media/media.module';
import { RbacModule } from '../../rbac/rbac.module';
import { AdminModule } from '../admin.module';
import { AdminAdsController } from '../ads/admin-ads.controller';
import { AdminAnalyticsController } from '../analytics/admin-analytics.controller';
import { AdminCampaignsController } from '../campaigns/admin-campaigns.controller';
import { AdminFinanceController } from '../finance/admin-finance.controller';
import { AdminSecurityController } from '../security/admin-security.controller';
import { IpAllowlistGuard } from '../security/ip-allowlist.guard';
import { AdminOpsController } from './admin-ops.controller';

/**
 * W5 admin operatsiyalari: moliya, reklama, push kampaniyalar, tizim/bayroqlar/versiya, analitika, xavfsizlik.
 * Qaytarish — W6 `BillingRefundService` (BillingModule) orqali.
 * `IpAllowlistGuard` — global guard (faqat /admin/* marshrutlari).
 */
@Module({
  imports: [AdminModule, AuditModule, BillingModule, MediaModule, RbacModule],
  controllers: [
    AdminFinanceController,
    AdminAdsController,
    AdminCampaignsController,
    AdminOpsController,
    AdminAnalyticsController,
    AdminSecurityController,
  ],
  providers: [IpAllowlistGuard, { provide: APP_GUARD, useExisting: IpAllowlistGuard }],
})
export class AdminOpsModule {}
