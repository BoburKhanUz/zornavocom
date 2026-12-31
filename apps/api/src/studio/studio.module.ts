import { SecurityModule } from '../common/security/security.module';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { PartnersModule } from '../partners/partners.module';
import { SmsModule } from '../sms/sms.module';
import { StudioApplicationsService } from './applications/studio-applications.service';
import { PlatformShareService } from '../royalty/platform-share.service';
import { StudioMfaGuard } from './common/studio-mfa.guard';
import { StudioQueueService } from './common/studio-queue.service';
import { StudioScopeService } from './common/studio-scope.service';
import { StudioStorageService } from './common/studio-storage.service';
import { StudioCommentsService } from './comments/studio-comments.service';
import { StudioInsightsController } from './revenue/studio-insights.controller';
import { StudioRevenueService } from './revenue/studio-revenue.service';
import { StudioStatsService } from './stats/studio-stats.service';
import { StudioContractsController } from './contracts/studio-contracts.controller';
import { StudioContractsService } from './contracts/studio-contracts.service';
import { StudioLabelsController } from './labels/studio-labels.controller';
import { StudioLabelsService } from './labels/studio-labels.service';
import { StudioProfileController } from './profile/studio-profile.controller';
import { StudioProfileService } from './profile/studio-profile.service';
import { StudioReleasesController } from './releases/studio-releases.controller';
import { StudioReleasesService } from './releases/studio-releases.service';
import { StudioRevisionsService } from './releases/studio-revisions.service';
import { StudioContextService } from './studio-context.service';
import { StudioController } from './studio.controller';
import { StudioUploadsController } from './uploads/studio-uploads.controller';
import { StudioUploadsService } from './uploads/studio-uploads.service';

/** San'atkor va leybl kabinetlari API'si (`/studio/*`). */
@Module({
  imports: [SecurityModule, AuthModule, CatalogModule, PartnersModule, SmsModule],
  controllers: [
    StudioController,
    StudioUploadsController,
    StudioProfileController,
    StudioReleasesController,
    StudioLabelsController,
    StudioContractsController,
    StudioInsightsController,
  ],
  providers: [
    StudioMfaGuard,
    StudioQueueService,
    StudioScopeService,
    StudioStorageService,
    StudioUploadsService,
    StudioApplicationsService,
    StudioContextService,
    StudioProfileService,
    StudioReleasesService,
    StudioRevisionsService,
    StudioLabelsService,
    StudioContractsService,
    // Holatsiz servis: RoyaltyModule → AdminModule → StudioModule aylanma bog'lanishini oldini olish uchun bevosita.
    PlatformShareService,
    StudioStatsService,
    StudioRevenueService,
    StudioCommentsService,
  ],
  exports: [
    StudioQueueService,
    StudioStorageService,
    StudioScopeService,
    StudioUploadsService,
    StudioReleasesService,
  ],
})
export class StudioModule {}
