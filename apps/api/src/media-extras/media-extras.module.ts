import { Global, Module } from '@nestjs/common';
import { AdsModule } from '../ads/ads.module';
import { MediaModule } from '../media/media.module';
import { StudioModule } from '../studio/studio.module';
import { MediaExtrasController } from './media-extras.controller';
import { StudioMediaExtrasController } from './studio-media-extras.controller';
import { StudioMediaExtrasService } from './studio-media-extras.service';
import { VideoReplacementService } from './video-replacement.service';
import { YoutubeThumbnailService } from './youtube-thumbnail.service';
import { VideosReadService } from './videos-read.service';

/**
 * Klip/videolar va ringtonlar: tinglovchi (`/videos`, `/tracks/:id/videos`, `/ringtones/:id/download` …) va studio
 * (`/studio/videos`, `/studio/ringtones`). Global — bosh sahifa (`HomeService`, "Kliplar" bo'limi) `VideosReadService` dan oladi.
 */
@Global()
@Module({
  imports: [MediaModule, StudioModule, AdsModule],
  controllers: [MediaExtrasController, StudioMediaExtrasController],
  providers: [
    VideosReadService,
    YoutubeThumbnailService,
    StudioMediaExtrasService,
    VideoReplacementService,
  ],
  exports: [VideosReadService, VideoReplacementService],
})
export class MediaExtrasModule {}
