import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { MediaModule } from '../media/media.module';
import { PlaybackService } from './playback.service';
import { PlayerController } from './player.controller';
import { SkipLimiterService } from './skip-limiter.service';

@Module({ imports: [CatalogModule, MediaModule], controllers: [PlayerController], providers: [PlaybackService, SkipLimiterService], exports: [PlaybackService] })
export class PlayerModule {}
