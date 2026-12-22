import { Module } from '@nestjs/common';
import { NeighboursStore } from './neighbours.store';
import { PopularityService } from './popularity.service';
import { RadioService } from './radio.service';
import { RecommendationsController } from './recommendations.controller';
import { RecommendationsService } from './recommendations.service';

/** Tavsiyalar: co-occurrence qo'shnilari (Redis), "siz uchun", radio, Discover Weekly, oylik tinglovchilar. */
@Module({
  controllers: [RecommendationsController],
  providers: [NeighboursStore, PopularityService, RecommendationsService, RadioService],
  exports: [NeighboursStore, PopularityService, RecommendationsService, RadioService],
})
export class RecommendationsModule {}
