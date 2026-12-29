import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { MediaModule } from '../media/media.module';
import { AdminController } from './admin.controller';
import { AdminMeController } from './admin-me.controller';
import { ApprovalService } from './approval.service';
import { AdminViewHelper } from './common/admin-view.util';
import { JobQueueService } from './common/job-queue.service';
import { SearchModule } from '../search/search.module';
import { CatalogAdminController } from './catalog/catalog-admin.controller';
import { CatalogAdminService } from './catalog/catalog-admin.service';
import { CatalogOpsService } from './catalog/catalog-ops.service';
import { CatalogReleasesController } from './catalog/catalog-releases.controller';
import { CatalogReleasesService } from './catalog/catalog-releases.service';
import { MediaExtrasModule } from '../media-extras/media-extras.module';
import { StudioModule } from '../studio/studio.module';
import { EditorialController } from './editorial/editorial.controller';
import { EditorialService } from './editorial/editorial.service';
import { MfaEnrolmentService } from '../auth/mfa-enrolment.service';
import { PrivateFilesService } from './common/private-files.service';
import { SupportPrivacyService } from './users/support-privacy.service';
import { UsersAdminController } from './users/users-admin.controller';
import { UsersAdminService } from './users/users-admin.service';
import { PartnersModule } from '../partners/partners.module';
import { PartnersAdminController } from './partners/partners-admin.controller';
import { PartnersAdminService } from './partners/partners-admin.service';
import { TrustAdminController } from './trust/trust-admin.controller';
import { TrustAdminService } from './trust/trust-admin.service';
import { ModerationController } from './moderation/moderation.controller';
import { ModerationService } from './moderation/moderation.service';

@Module({
  imports: [
    AuthModule,
    CatalogModule,
    MediaExtrasModule,
    MediaModule,
    PartnersModule,
    SearchModule,
    StudioModule,
  ],
  controllers: [
    AdminController,
    AdminMeController,
    ModerationController,
    CatalogAdminController,
    CatalogReleasesController,
    EditorialController,
    UsersAdminController,
    PartnersAdminController,
    TrustAdminController,
  ],
  providers: [
    ApprovalService,
    AdminViewHelper,
    JobQueueService,
    ModerationService,
    CatalogAdminService,
    CatalogOpsService,
    CatalogReleasesService,
    EditorialService,
    UsersAdminService,
    SupportPrivacyService,
    PrivateFilesService,
    MfaEnrolmentService,
    PartnersAdminService,
    TrustAdminService,
  ],
  exports: [ApprovalService, JobQueueService],
})
export class AdminModule {}
