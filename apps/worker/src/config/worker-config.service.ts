import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from './worker-env';

/** Tiplangan worker konfiguratsiyasi (API kalitlari + worker kalitlari). API servislari `AppConfig` ni oladi. */
@Injectable()
export class WorkerConfig {
  constructor(private readonly config: ConfigService<Env, true>) {}

  get<K extends keyof Env>(key: K): Env[K] {
    return this.config.get(key, { infer: true });
  }

  get isProduction(): boolean {
    return this.get('NODE_ENV') === 'production';
  }
}
