import { Global, Module } from '@nestjs/common';
import { ListenerQueuesService } from './listener-queues.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

/** Global: boshqa modullar (izohlar, maxfiylik ...) `NotificationsService.notify()` va navbatlardan foydalanadi. */
@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, ListenerQueuesService],
  exports: [NotificationsService, ListenerQueuesService],
})
export class NotificationsModule {}
