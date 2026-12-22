import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminController } from './admin.controller';
import { ApprovalService } from './approval.service';

@Module({ imports: [AuthModule], controllers: [AdminController], providers: [ApprovalService], exports: [ApprovalService] })
export class AdminModule {}
