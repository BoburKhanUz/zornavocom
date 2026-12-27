import { Module } from '@nestjs/common';
import { WelcomeTrialModule } from '../billing/welcome-trial.service';
import { CatalogModule } from '../catalog/catalog.module';
import { MediaModule } from '../media/media.module';
import { PlaybackService } from './playback.service';
import { PlayerController } from './player.controller';
import { SkipLimiterService } from './skip-limiter.service';

@Module({
  imports: [CatalogModule, MediaModule, WelcomeTrialModule],
  controllers: [PlayerController],
  providers: [PlaybackService, SkipLimiterService],
  exports: [PlaybackService],
})
export class PlayerModule {}
