import { Module } from '@nestjs/common';
import { EntitlementService } from './entitlement.service';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';
import { StorageService } from './storage.service';

@Module({
  controllers: [MediaController],
  providers: [MediaService, StorageService, EntitlementService],
  exports: [MediaService, EntitlementService],
})
export class MediaModule {}
