import { Module } from '@nestjs/common';
import { ChartsModule } from '../charts/charts.module';
import { RecommendationsModule } from '../recommendations/recommendations.module';
import { SearchModule } from '../search/search.module';
import { ArtistExtrasService } from './artists/artist-extras.service';
import { CollectionsService } from './collections/collections.service';
import { DiscoveryCoreModule } from './common/discovery-core.module';
import { DiscoveryController } from './discovery.controller';
import { DiscoveryJobsService } from './discovery-jobs.service';
import { GenresService } from './genres/genres.service';
import { HomeService } from './home/home.service';
import { LyricsService } from './lyrics/lyrics.service';

/**
 * Kashfiyot: bosh sahifa, janr/kayfiyat, to'plamlar, qo'shiq matni, artist sahifasi qo'shimchalari va
 * worker vazifalari dispetcheri. Qidiruv, chartlar va tavsiyalar — alohida modullar (shu yerda import qilinadi).
 */
@Module({
  imports: [DiscoveryCoreModule, SearchModule, ChartsModule, RecommendationsModule],
  controllers: [DiscoveryController],
  providers: [
    HomeService,
    GenresService,
    CollectionsService,
    LyricsService,
    ArtistExtrasService,
    DiscoveryJobsService,
  ],
  exports: [DiscoveryJobsService, HomeService],
})
export class DiscoveryModule {}
