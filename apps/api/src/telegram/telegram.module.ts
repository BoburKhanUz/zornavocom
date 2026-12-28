import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TelegramBotService } from './telegram-bot.service';
import { TelegramPollerService } from './telegram-poller.service';
import { TelegramAuthController, TelegramLinkController } from './telegram.controller';

@Module({
  imports: [AuthModule],
  controllers: [TelegramAuthController, TelegramLinkController],
  providers: [TelegramBotService, TelegramPollerService],
  exports: [TelegramBotService],
})
export class TelegramModule {}
