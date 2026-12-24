import { Module } from '@nestjs/common';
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
import { AppleAppStoreClient } from './store/apple-app-store.client';
import { GooglePlayClient } from './store/google-play.client';

/**
 * "Erta tinglash" (presale) — docs/PRESALE.md. Kirish qoidalari va oqim himoyasi — global `PresaleAccessModule`
 * (pleyer va AES kalit ham ishlatadi); fon jarayonlari va billing ishlovchisi — `PresaleCoreModule`.
 */
@Module({
  imports: [PresaleCoreModule, BillingCoreModule, MediaModule, StudioModule],
  controllers: [PresaleController, PresaleStudioController, PresaleAdminController],
  providers: [PresaleService, PresaleCheckoutService, PresaleStoreService, PresalePreviewService, AppleAppStoreClient, GooglePlayClient],
  exports: [PresaleService],
})
export class PresaleModule {}
