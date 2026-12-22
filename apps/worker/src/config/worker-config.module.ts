import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppConfig } from '../../../api/src/config/app-config.service';
import { WorkerConfig } from './worker-config.service';
import { validateWorkerEnv } from './worker-env';

/**
 * API'ning `AppConfig` i ham shu yerda beriladi (API servislari — SettingsService, SmsService, UsersService —
 * uni kutadi); qiymatlar `validateWorkerEnv` dan (API sxemasi + worker sxemasi).
 */
@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: ['.env', '../../.env'],
      validate: validateWorkerEnv,
    }),
  ],
  providers: [AppConfig, WorkerConfig],
  exports: [AppConfig, WorkerConfig],
})
export class WorkerConfigModule {}
