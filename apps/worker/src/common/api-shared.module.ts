import { DislikesService } from '../../../api/src/recommendations/oqim/dislikes.service';
import { Global, Module } from '@nestjs/common';
import { ChartsService } from '../../../api/src/charts/charts.service';
import { CatalogInvalidationService } from '../../../api/src/discovery/common/catalog-invalidation.service';
import { CatalogReadService } from '../../../api/src/discovery/common/catalog-read.service';
import { DiscoveryCacheService } from '../../../api/src/discovery/common/discovery-cache.service';
import { DiscoveryJobsService } from '../../../api/src/discovery/discovery-jobs.service';
import {
  IntegrationConfigService,
  INTEGRATIONS_ENV,
} from '../../../api/src/integrations/integration-config.service';
import { MetricsService } from '../../../api/src/metrics/metrics.service';
import { ListenerQueuesService } from '../../../api/src/notifications/listener-queues.service';
import { NotificationsService } from '../../../api/src/notifications/notifications.service';
import { QueueProducer } from '../../../api/src/queues/queue-producer.service';
import { NeighboursStore } from '../../../api/src/recommendations/neighbours.store';
import { PopularityService } from '../../../api/src/recommendations/popularity.service';
import { RecommendationsService } from '../../../api/src/recommendations/recommendations.service';
import { MeiliClient } from '../../../api/src/search/meili.client';
import { SearchIndexProducer } from '../../../api/src/search/search-index.producer';
import { SearchIndexService } from '../../../api/src/search/search-index.service';
import { SettingsService } from '../../../api/src/settings/settings.service';
import { WorkerConfig } from '../config/worker-config.service';
import { BULL_CONNECTION, createBullConnection, QueueService } from './queues';

/**
 * API servislari (controller'larsiz) — worker biznes mantiqini qayta yozmaydi, API manba kodini chaqiradi:
 * - integratsiyalar seyfi (`IntegrationConfigService`: SMS, billing, SMTP, Expo kalitlari — seyf > env > default);
 * - bildirishnomalar (`NotificationsService.notify` — domen hodisalari, eksport xabari);
 * - qidiruv indeksi (`SearchIndexService`) va kashfiyot vazifalari (`DiscoveryJobsService`: chartlar, tavsiyalar);
 * - ishlab chiqaruvchi `QueueProducer` (= worker `QueueService`, umumiy BullMQ ulanishi).
 * API'da bu modullarning controller'lari bor (va ular global guard'larga tayanadi) — worker'da faqat servislar kerak.
 */
@Global()
@Module({
  providers: [
    SettingsService,
    MetricsService,
    { provide: INTEGRATIONS_ENV, useValue: process.env },
    IntegrationConfigService,
    {
      provide: BULL_CONNECTION,
      inject: [WorkerConfig],
      useFactory: (c: WorkerConfig) => createBullConnection(c.get('REDIS_URL')),
    },
    QueueService,
    { provide: QueueProducer, useExisting: QueueService },
    ListenerQueuesService,
    NotificationsService,
    MeiliClient,
    SearchIndexService,
    SearchIndexProducer,
    CatalogReadService,
    DiscoveryCacheService,
    CatalogInvalidationService,
    ChartsService,
    NeighboursStore,
    PopularityService,
    DislikesService,
    RecommendationsService,
    DiscoveryJobsService,
  ],
  exports: [
    SettingsService,
    MetricsService,
    IntegrationConfigService,
    BULL_CONNECTION,
    QueueService,
    QueueProducer,
    ListenerQueuesService,
    NotificationsService,
    MeiliClient,
    SearchIndexService,
    SearchIndexProducer,
    DiscoveryCacheService,
    CatalogInvalidationService,
    DiscoveryJobsService,
  ],
})
export class ApiSharedModule {}
