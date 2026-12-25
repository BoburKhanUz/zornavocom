import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { isIntegrationId, type IntegrationConfig, type IntegrationId } from '@zornavo/shared';
import type Redis from 'ioredis';
import { FieldEncryptionService } from '../common/security/field-encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { IntegrationConfigResolver } from './integration-config.core';

export const INTEGRATIONS_INVALIDATE_CHANNEL = 'integrations:invalidate';
/** Xotira keshi muddati: pub/sub ishlamay qolsa ham o'zgarish shu vaqt ichida yetib boradi. */
const MEMORY_TTL_MS = 30_000;
/** Env manbasi (testlarda almashtirish uchun). Standart — `process.env`. */
export const INTEGRATIONS_ENV = Symbol('INTEGRATIONS_ENV');

/**
 * Provayderlar uchun yagona kirish nuqtasi: `await integrations.get('sms.eskiz')` → `{ email, password, ... }`.
 * DB seyfi > env > default; 30 s xotira keshi; o'zgarishda Redis pub/sub orqali barcha API/worker instansiyalarida
 * kesh darhol tozalanadi. Qiymatlar hech qachon logga yozilmaydi.
 */
@Injectable()
export class IntegrationConfigService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IntegrationConfigService.name);
  private readonly resolver: IntegrationConfigResolver;
  private subscriber?: Redis;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FieldEncryptionService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(INTEGRATIONS_ENV) env: Readonly<Record<string, string | undefined>>,
  ) {
    this.resolver = new IntegrationConfigResolver({
      env,
      ttlMs: MEMORY_TTL_MS,
      loadRows: (integration) =>
        this.prisma.integrationSecret.findMany({
          where: integration ? { integration } : {},
          select: { integration: true, field: true, valueEnc: true },
        }),
      decrypt: (payload, aad) => this.crypto.decrypt(payload, aad),
      onError: (err, ctx) =>
        this.logger.error(
          { err: (err as Error)?.name, ...ctx },
          'Integratsiya qiymati deshifrlanmadi — env zaxirasi ishlatiladi',
        ),
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      this.subscriber = this.redis.duplicate();
      await this.subscriber.subscribe(INTEGRATIONS_INVALIDATE_CHANNEL);
      this.subscriber.on('message', (_ch, id: string) => {
        if (id === '*') this.resolver.invalidate('*');
        else if (isIntegrationId(id)) this.resolver.invalidate(id);
      });
    } catch (err) {
      this.logger.warn({ err }, 'Integratsiyalar pub/sub ulanmadi — faqat TTL bilan ishlaydi');
    }
    await this.resolver
      .warmUp()
      .catch((err) => this.logger.warn({ err }, 'Integratsiyalar oldindan yuklanmadi'));
  }

  async onModuleDestroy(): Promise<void> {
    await this.subscriber?.quit().catch(() => undefined);
  }

  /** Deshifrlangan konfiguratsiya. Provayder har yuborishda chaqirishi mumkin (kesh tez). */
  get<I extends IntegrationId>(id: I): Promise<IntegrationConfig<I>> {
    return this.resolver.get(id);
  }

  /** Sinxron (keshdan) — faqat sinxron interfeyslar uchun (`isConfigured()`). */
  peek<I extends IntegrationId>(id: I): IntegrationConfig<I> {
    return this.resolver.peek(id);
  }

  /** Lokal keshni tozalaydi va boshqa instansiyalarga xabar beradi. */
  async invalidate(id: IntegrationId | '*'): Promise<void> {
    this.resolver.invalidate(id);
    await this.redis.publish(INTEGRATIONS_INVALIDATE_CHANNEL, id).catch(() => undefined);
  }
}

/** Majburiy maydonlarni olish: biror maydon bo'lmasa xato (qiymatsiz xabar). */
export function requireIntegrationFields<
  I extends IntegrationId,
  K extends keyof IntegrationConfig<I>,
>(id: I, cfg: IntegrationConfig<I>, ...keys: K[]): { [P in K]-?: string } {
  const missing = keys.filter((k) => !cfg[k]);
  if (missing.length)
    throw new Error(`Integratsiya sozlanmagan: ${id} (${missing.map(String).join(', ')})`);
  return Object.fromEntries(keys.map((k) => [k, cfg[k] as string])) as { [P in K]-?: string };
}
