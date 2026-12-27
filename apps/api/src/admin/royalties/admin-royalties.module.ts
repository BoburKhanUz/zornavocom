import { Module } from '@nestjs/common';
import { AdminModule } from '../admin.module';
import { RoyaltyModule } from '../../royalty/royalty.module';
import { AdminPayoutAccountsController } from './admin-payout-accounts.controller';
import { AdminPayoutRequestsController } from './admin-payout-requests.controller';
import { AdminRoyaltiesController } from './admin-royalties.controller';
import { PayoutRequestsService } from './payout-requests.service';

@Module({
  imports: [RoyaltyModule, AdminModule],
  controllers: [
    AdminRoyaltiesController,
    AdminPayoutAccountsController,
    AdminPayoutRequestsController,
  ],
  providers: [PayoutRequestsService],
})
export class AdminRoyaltiesModule {}
