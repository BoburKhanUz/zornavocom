import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { PlatformShareNoticeService } from './platform-share-notice.service';
import { PlatformShareService } from './platform-share.service';
import { RevenueRecognitionService } from './revenue-recognition.service';
import { RoyaltyCalculationService } from './royalty-calculation.service';
import { RoyaltyInputsRepository } from './royalty-inputs.repository';
import { RoyaltyLedgerService } from './royalty-ledger.service';

/** Royalti hisob dvigateli (API, worker va CLI uchun umumiy). */
@Module({
  imports: [AdminModule],
  providers: [
    PlatformShareService,
    PlatformShareNoticeService,
    RoyaltyInputsRepository,
    RoyaltyCalculationService,
    RoyaltyLedgerService,
    RevenueRecognitionService,
  ],
  exports: [
    PlatformShareService,
    PlatformShareNoticeService,
    RoyaltyCalculationService,
    RoyaltyLedgerService,
    RevenueRecognitionService,
  ],
})
export class RoyaltyModule {}
