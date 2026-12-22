import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { MediaModule } from '../media/media.module';
import { AdminController } from './admin.controller';
import { AdminMeController } from './admin-me.controller';
import { ApprovalService } from './approval.service';
import { AdminViewHelper } from './common/admin-view.util';
import { JobQueueService } from './common/job-queue.service';
import { CatalogAdminController } from './catalog/catalog-admin.controller';
import { CatalogAdminService } from './catalog/catalog-admin.service';
import { CatalogOpsService } from './catalog/catalog-ops.service';
import { EditorialController } from './editorial/editorial.controller';
import { EditorialService } from './editorial/editorial.service';
import { MfaEnrolmentService } from '../auth/mfa-enrolment.service';
import { PrivateFilesService } from './common/private-files.service';
import { SupportPrivacyService } from './users/support-privacy.service';
import { UsersAdminController } from './users/users-admin.controller';
import { UsersAdminService } from './users/users-admin.service';
import { ModerationController } from './moderation/moderation.controller';
import { ModerationService } from './moderation/moderation.service';

@Module({
  imports: [AuthModule, CatalogModule, MediaModule],
  controllers: [AdminController, AdminMeController, ModerationController, CatalogAdminController, EditorialController, UsersAdminController],
  providers: [ApprovalService, AdminViewHelper, JobQueueService, ModerationService, CatalogAdminService, CatalogOpsService, EditorialService, UsersAdminService, SupportPrivacyService, PrivateFilesService, MfaEnrolmentService],
  exports: [ApprovalService, JobQueueService],
})
export class AdminModule {}
