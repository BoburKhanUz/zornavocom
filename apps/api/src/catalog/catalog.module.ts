import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { ReleaseService } from './release.service';
import { SitemapController } from './sitemap.controller';
import { SitemapService } from './sitemap.service';

@Module({
  controllers: [CatalogController, SitemapController],
  providers: [CatalogService, ReleaseService, SitemapService],
  exports: [CatalogService, ReleaseService],
})
export class CatalogModule {}
