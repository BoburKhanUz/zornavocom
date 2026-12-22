import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuditModule } from '../../audit/audit.module';
import { MediaModule } from '../../media/media.module';
import { RbacModule } from '../../rbac/rbac.module';
import { AdminModule } from '../admin.module';
import { AdminAdsController } from '../ads/admin-ads.controller';
import { AdminAnalyticsController } from '../analytics/admin-analytics.controller';
import { AdminCampaignsController } from '../campaigns/admin-campaigns.controller';
import { AdminFinanceController } from '../finance/admin-finance.controller';
import { RefundGateway } from '../finance/refund-gateway';
import { AdminSecurityController } from '../security/admin-security.controller';
import { IpAllowlistGuard } from '../security/ip-allowlist.guard';
import { AdminOpsController } from './admin-ops.controller';

/**
 * W5 admin operatsiyalari: moliya, reklama, push kampaniyalar, tizim/bayroqlar/versiya, analitika, xavfsizlik.
 * `RefundGateway` eksport qilinadi — to'lov provayderlari moduli o'z qaytarish adapterini ro'yxatdan o'tkazadi.
 * `IpAllowlistGuard` — global guard (faqat /admin/* marshrutlari).
 */
@Module({
  imports: [AdminModule, AuditModule, MediaModule, RbacModule],
  controllers: [AdminFinanceController, AdminAdsController, AdminCampaignsController, AdminOpsController, AdminAnalyticsController, AdminSecurityController],
  providers: [RefundGateway, IpAllowlistGuard, { provide: APP_GUARD, useExisting: IpAllowlistGuard }],
  exports: [RefundGateway],
})
export class AdminOpsModule {}
