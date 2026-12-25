import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { ReleaseService } from './release.service';

@Module({
  controllers: [CatalogController],
  providers: [CatalogService, ReleaseService],
  exports: [CatalogService, ReleaseService],
})
export class CatalogModule {}
