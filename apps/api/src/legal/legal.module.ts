import { Global, Module } from '@nestjs/common';
import { LegalAcceptanceService } from './legal-acceptance.service';
import { LegalPublishPolicy } from './legal-publish.policy';
import { LegalController } from './legal.controller';
import { LegalService } from './legal.service';

/**
 * Huquqiy hujjatlar: ommaviy API, 13²-modda chop etish qoidasi (admin shartnomalar `LegalPublishPolicy` dan
 * foydalanadi) va qabul qilish yozuvlari (auth ro'yxatdan o'tishda `LegalAcceptanceService`). Global — boshqa
 * modullar import ro'yxatini o'zgartirmasdan inject qiladi.
 */
@Global()
@Module({
  controllers: [LegalController],
  providers: [LegalService, LegalAcceptanceService, LegalPublishPolicy],
  exports: [LegalService, LegalAcceptanceService, LegalPublishPolicy],
})
export class LegalModule {}
