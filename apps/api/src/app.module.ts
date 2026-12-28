import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import type Redis from 'ioredis';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { AdminModule } from './admin/admin.module';
import { QueueModule } from './admin/ops/queue-registry';
import { AdminRoyaltiesModule } from './admin/royalties/admin-royalties.module';
import { AdminOpsModule } from './admin/ops/admin-ops.module';
import { AuditInterceptor } from './audit/audit.interceptor';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { CsrfGuard } from './auth/guards/csrf.guard';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { GuestAccessGuard } from './auth/guards/guest-access.guard';
import { MaintenanceGuard } from './auth/guards/maintenance.guard';
import { RolesGuard } from './auth/guards/roles.guard';
import { RevocationModule } from './auth/revocation.service';
import { CatalogModule } from './catalog/catalog.module';
import { DiscoveryModule } from './discovery/discovery.module';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard';
import { LOG_REDACT_PATHS, logSafePath } from './common/security/mask.util';
import { SecurityModule } from './common/security/security.module';
import { AppConfig } from './config/app-config.service';
import { AppConfigModule } from './config/config.module';
import { HealthModule } from './health/health.module';
import { ListenerModule } from './listener.module';
import { AccountExtrasModule } from './support/account-extras.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { LegalModule } from './legal/legal.module';
import { MediaModule } from './media/media.module';
import { PresaleAccessModule } from './presale/presale-access.module';
import { PresaleModule } from './presale/presale.module';
import { MediaExtrasModule } from './media-extras/media-extras.module';
import { MetricsModule } from './metrics/metrics.module';
import { PartnersModule } from './partners/partners.module';
import { PolicyModule } from './policy/policy.module';
import { RbacModule } from './rbac/rbac.module';
import { PrismaModule } from './prisma/prisma.module';
import { QueuesModule } from './queues/queues.module';
import { REDIS, RedisModule } from './redis/redis.module';
import { SettingsModule } from './settings/settings.module';
import { StudioModule } from './studio/studio.module';
import { TelegramModule } from './telegram/telegram.module';
import { UsersModule } from './users/users.module';
import { UsernamesModule } from './usernames/usernames.module';

/** pino-pretty faqat dev bog'liqlik — production image'da bo'lmaydi. */
function hasPinoPretty(): boolean {
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

@Module({
  imports: [
    AppConfigModule,
    LoggerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        pinoHttp: {
          level: config.get('LOG_LEVEL'),
          redact: { paths: LOG_REDACT_PATHS, censor: '[REDACTED]' },
          genReqId: (req) => {
            const h = req.headers['x-request-id'];
            return typeof h === 'string' && /^[\w-]{8,64}$/.test(h) ? h : randomUUID();
          },
          autoLogging: { ignore: (req) => (req.url ?? '').startsWith('/health') },
          // So'rov tanasi logga yozilmaydi; faqat metod, yo'l, status, vaqt.
          serializers: {
            req: (req: { id: string; method: string; url: string }) => ({
              id: req.id,
              method: req.method,
              url: logSafePath(req.url),
            }),
          },
          transport:
            config.isProduction || config.isTest || !hasPinoPretty()
              ? undefined
              : { target: 'pino-pretty', options: { singleLine: true } },
        },
      }),
    }),
    PrismaModule,
    RedisModule,
    QueuesModule,
    SecurityModule,
    RevocationModule,
    ThrottlerModule.forRootAsync({
      inject: [REDIS],
      useFactory: (redis: Redis) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }],
        storage: new ThrottlerStorageRedisService(redis),
      }),
    }),
    SettingsModule,
    LegalModule,
    AuditModule,
    RbacModule,
    PolicyModule,
    PresaleAccessModule,
    UsersModule,
    UsernamesModule,
    AuthModule,
    CatalogModule,
    DiscoveryModule,
    MediaModule,
    IntegrationsModule,
    BillingModule,
    AdminModule,
    QueueModule,
    AdminRoyaltiesModule,
    AdminOpsModule,
    PartnersModule,
    ListenerModule,
    AccountExtrasModule,
    TelegramModule,
    StudioModule,
    MediaExtrasModule,
    PresaleModule,
    HealthModule,
    MetricsModule,
  ],
  providers: [
    // Tartib muhim: cheklov → autentifikatsiya → CSRF → rollar/2FA/step-up → texnik ishlar rejimi.
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
    { provide: APP_GUARD, useExisting: CsrfGuard },
    { provide: APP_GUARD, useExisting: RolesGuard },
    { provide: APP_GUARD, useExisting: MaintenanceGuard },
    { provide: APP_GUARD, useExisting: GuestAccessGuard },
    { provide: APP_INTERCEPTOR, useExisting: AuditInterceptor },
  ],
})
export class AppModule {}
