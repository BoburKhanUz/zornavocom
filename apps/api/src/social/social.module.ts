import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { CommentsService } from './comments.service';
import { SharesService } from './shares.service';
import { SocialController } from './social.controller';

@Module({
  imports: [CatalogModule],
  controllers: [SocialController],
  providers: [CommentsService, SharesService],
  exports: [CommentsService, SharesService],
})
export class SocialModule {}
