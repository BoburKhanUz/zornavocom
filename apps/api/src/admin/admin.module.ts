import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { MediaModule } from '../media/media.module';
import { AdminController } from './admin.controller';
import { AdminMeController } from './admin-me.controller';
import { ApprovalService } from './approval.service';
import { AdminViewHelper } from './common/admin-view.util';
import { JobQueueService } from './common/job-queue.service';
import { ModerationController } from './moderation/moderation.controller';
import { ModerationService } from './moderation/moderation.service';

@Module({
  imports: [AuthModule, CatalogModule, MediaModule],
  controllers: [AdminController, AdminMeController, ModerationController],
  providers: [ApprovalService, AdminViewHelper, JobQueueService, ModerationService],
  exports: [ApprovalService, JobQueueService],
})
export class AdminModule {}
