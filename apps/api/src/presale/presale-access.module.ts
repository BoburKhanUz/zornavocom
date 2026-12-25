import { Global, Module } from '@nestjs/common';
import { PresaleAccessService } from './presale-access.service';
import { PresaleConfig } from './presale.config';
import { StreamProtectionService } from './stream-protection.service';

/**
 * Yengil, global modul: premyeradan oldingi kirish qoidalari va oqim himoyasi. Pleyer (`PlaybackService`) va
 * AES kalit (`MediaService.hlsKey`) shu servislardan foydalanadi — ular presale modulining qolgan qismiga
 * (billing, do'konlar) bog'lanmaydi.
 */
@Global()
@Module({
  providers: [PresaleConfig, PresaleAccessService, StreamProtectionService],
  exports: [PresaleConfig, PresaleAccessService, StreamProtectionService],
})
export class PresaleAccessModule {}
