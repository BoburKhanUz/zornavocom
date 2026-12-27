import { Module } from '@nestjs/common';
import { PrivateFilesService } from '../admin/common/private-files.service';
import { PrivacyController } from './privacy.controller';
import { PrivacyService } from './privacy.service';

@Module({ controllers: [PrivacyController], providers: [PrivacyService, PrivateFilesService] })
export class PrivacyModule {}
