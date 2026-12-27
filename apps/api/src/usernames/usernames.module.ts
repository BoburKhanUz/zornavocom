import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SocialGraphModule } from '../social-graph/social-graph.module';
import { UsernamesController } from './usernames.controller';
import { UsernamesService } from './usernames.service';

@Module({
  imports: [AuthModule, SocialGraphModule],
  controllers: [UsernamesController],
  providers: [UsernamesService],
})
export class UsernamesModule {}
