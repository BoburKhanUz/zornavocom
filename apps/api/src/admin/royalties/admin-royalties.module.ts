import { Module } from '@nestjs/common';
import { RoyaltyModule } from '../../royalty/royalty.module';
import { AdminPayoutAccountsController } from './admin-payout-accounts.controller';
import { AdminRoyaltiesController } from './admin-royalties.controller';

@Module({ imports: [RoyaltyModule], controllers: [AdminRoyaltiesController, AdminPayoutAccountsController] })
export class AdminRoyaltiesModule {}
