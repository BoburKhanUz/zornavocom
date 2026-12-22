import { Global, Module } from '@nestjs/common';
import { CatalogReadService } from './catalog-read.service';
import { DiscoveryCacheService } from './discovery-cache.service';

/**
 * Kashfiyot modullari uchun umumiy servislar: katalogni tinglovchi uchun o'qish (ko'rinish, hudud, xaritalash)
 * va tag versiyali Redis kesh. Global — boshqa modullar `DiscoveryCacheService.invalidate()` ni import qilmasdan chaqira oladi.
 */
@Global()
@Module({ providers: [CatalogReadService, DiscoveryCacheService], exports: [CatalogReadService, DiscoveryCacheService] })
export class DiscoveryCoreModule {}
