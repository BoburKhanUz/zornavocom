import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { BillingCoreModule } from '../billing/billing-core.module';
import { MediaModule } from '../media/media.module';
import { StudioModule } from '../studio/studio.module';
import { PresaleAdminController } from './presale-admin.controller';
import { PresaleCheckoutService } from './presale-checkout.service';
import { PresaleCoreModule } from './presale-core.module';
import { PresalePreviewService } from './presale-preview.service';
import { PresaleStoreService } from './presale-store.service';
import { PresaleStudioController } from './presale-studio.controller';
import { PresaleController } from './presale.controller';
import { PresaleService } from './presale.service';
import { PresaleStoreNotificationsController } from './presale-store-notifications.controller';
import { PresaleRestoreApprovalService } from './presale-restore-approval.service';

/**
 * "Erta tinglash" (presale) — docs/PRESALE.md. Kirish qoidalari va oqim himoyasi — global `PresaleAccessModule`
 * (pleyer va AES kalit ham ishlatadi); fon jarayonlari va billing ishlovchisi — `PresaleCoreModule`.
 */
@Module({
  imports: [PresaleCoreModule, BillingCoreModule, MediaModule, StudioModule, AdminModule],
  controllers: [
    PresaleController,
    PresaleStudioController,
    PresaleAdminController,
    PresaleStoreNotificationsController,
  ],
  providers: [
    PresaleService,
    PresaleCheckoutService,
    PresaleStoreService,
    PresalePreviewService,
    PresaleRestoreApprovalService,
  ],
  exports: [PresaleService],
})
export class PresaleModule {}
