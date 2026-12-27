import { Global, Module } from '@nestjs/common';
import { SearchIndexProducer } from '../../search/search-index.producer';
import { CatalogInvalidationService } from './catalog-invalidation.service';
import { CatalogReadService } from './catalog-read.service';
import { DiscoveryCacheService } from './discovery-cache.service';

/**
 * Kashfiyot modullari uchun umumiy servislar: katalogni tinglovchi uchun o'qish (ko'rinish, hudud, xaritalash)
 * tag versiyali Redis kesh va katalog o'zgarishi ilgagi (`CatalogInvalidationService`). Global — boshqa modullar `DiscoveryCacheService.invalidate()` ni import qilmasdan chaqira oladi.
 */
@Global()
@Module({
  // SearchIndexProducer holatsiz (faqat QueueProducer) — SearchModule'dagi bilan bir xil navbatga yozadi.
  providers: [
    CatalogReadService,
    DiscoveryCacheService,
    SearchIndexProducer,
    CatalogInvalidationService,
  ],
  exports: [CatalogReadService, DiscoveryCacheService, CatalogInvalidationService],
})
export class DiscoveryCoreModule {}
