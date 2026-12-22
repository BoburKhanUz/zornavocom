import { Module } from '@nestjs/common';
import { RoyaltyModule } from '../../royalty/royalty.module';
import { AdminRoyaltiesController } from './admin-royalties.controller';

@Module({ imports: [RoyaltyModule], controllers: [AdminRoyaltiesController] })
export class AdminRoyaltiesModule {}
