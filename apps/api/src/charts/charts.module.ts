import { Module } from '@nestjs/common';
import { ChartsController } from './charts.controller';
import { ChartsService } from './charts.service';

/** Chartlar: kunlik/haftalik/oylik snapshot'lar (worker quradi) va o'qish endpointlari. */
@Module({ controllers: [ChartsController], providers: [ChartsService], exports: [ChartsService] })
export class ChartsModule {}
