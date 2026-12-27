import { Module } from '@nestjs/common';
import { AdsModule } from './ads/ads.module';
import { LibraryModule } from './library/library.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PlayerModule } from './player/player.module';
import { PlaylistsModule } from './playlists/playlists.module';
import { PlaysModule } from './plays/plays.module';
import { PrivacyModule } from './privacy/privacy.module';
import { SocialModule } from './social/social.module';
import { SocialGraphModule } from './social-graph/social-graph.module';

/** Tinglovchi API: kutubxona, pleylistlar, tinglash, pleyer/offline, reklama, izohlar/ulashish, bildirishnomalar, maxfiylik. */
@Module({
  imports: [
    NotificationsModule,
    LibraryModule,
    PlaylistsModule,
    PlaysModule,
    PlayerModule,
    AdsModule,
    SocialModule,
    SocialGraphModule,
    PrivacyModule,
  ],
})
export class ListenerModule {}
