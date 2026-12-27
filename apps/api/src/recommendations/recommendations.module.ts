import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { NeighboursStore } from './neighbours.store';
import { DislikesService } from './oqim/dislikes.service';
import { OqimAccessService } from './oqim/oqim-access.service';
import { OqimTagsService } from './oqim/oqim-tags.service';
import { OqimController } from './oqim/oqim.controller';
import { OqimService } from './oqim/oqim.service';
import { PopularityService } from './popularity.service';
import { RadioService } from './radio.service';
import { RecommendationsController } from './recommendations.controller';
import { RecommendationsService } from './recommendations.service';

/** Tavsiyalar: co-occurrence qo'shnilari (Redis), "siz uchun", radio, Discover Weekly, oylik tinglovchilar, oqim. */
@Module({
  imports: [MediaModule],
  controllers: [RecommendationsController, OqimController],
  providers: [
    NeighboursStore,
    PopularityService,
    RecommendationsService,
    RadioService,
    DislikesService,
    OqimService,
    OqimTagsService,
    OqimAccessService,
  ],
  exports: [
    NeighboursStore,
    PopularityService,
    RecommendationsService,
    RadioService,
    DislikesService,
    OqimTagsService,
    OqimAccessService,
  ],
})
export class RecommendationsModule {}
