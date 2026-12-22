import { Module } from '@nestjs/common';
import { MeiliClient } from './meili.client';
import { RecentSearchesService } from './recent-searches.service';
import { SearchIndexProducer } from './search-index.producer';
import { SearchIndexService } from './search-index.service';
import { SearchController } from './search.controller';
import { SearchService } from './search.service';

/**
 * Qidiruv: Meilisearch + pg_trgm zaxira, avtoto'ldirish, so'nggi qidiruvlar, indeks sinxronlash.
 * Boshqa modullar kontent o'zgarganda `SearchIndexProducer.changed(entity, ids)` ni chaqiradi.
 */
@Module({
  controllers: [SearchController],
  providers: [MeiliClient, SearchService, SearchIndexService, SearchIndexProducer, RecentSearchesService],
  exports: [MeiliClient, SearchService, SearchIndexService, SearchIndexProducer],
})
export class SearchModule {}
