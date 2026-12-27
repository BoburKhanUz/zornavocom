import { Global, Module } from '@nestjs/common';
import { WelcomeTrialModule } from '../billing/welcome-trial.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Global()
@Module({
  imports: [WelcomeTrialModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
