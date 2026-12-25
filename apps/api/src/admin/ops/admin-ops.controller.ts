import { HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { FeatureFlag as FlagRow } from '@prisma/client';
import {
  appVersionUpsertSchema,
  featureFlagPatchSchema,
  featureFlagUpsertSchema,
  flagsEvaluateQuerySchema,
  QUEUES,
  type AppVersionGate,
  type FeatureFlag,
} from '@zornavo/shared';
import Redis from 'ioredis';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Audit } from '../../audit/audit.decorator';
import {
  CurrentUser,
  GuestAllowed,
  Public,
  RequirePermission,
  StepUp,
} from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';
import { REDIS } from '../../redis/redis.module';
import { cached } from './cache';
import { isKnownQueue, KNOWN_QUEUES, QueueRegistry } from './queue-registry';

type Health = {
  name: string;
  status: 'healthy' | 'degraded' | 'down' | 'not_configured';
  latencyMs: number;
  uptime: number;
  detail?: string | null;
};
type Targeting = z.infer<typeof featureFlagUpsertSchema>['targeting'];
const PLATFORMS = ['ios', 'android', 'web', 'desktop'] as const;
const versionQuery = z.object({
  platform: z.enum(PLATFORMS),
  version: z
    .string()
    .regex(/^\d+\.\d+\.\d+$/)
    .optional(),
});

/** `1.10.0` > `1.9.3` — semver (faqat MAJOR.MINOR.PATCH). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split('.').map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/** Barqaror rollout: sha256(key:subject) ning birinchi 4 bayti mod 100. Bir foydalanuvchi uchun natija o'zgarmaydi. */
export function rolloutBucket(key: string, subject: string): number {
  return createHash('sha256').update(`${key}:${subject}`).digest().readUInt32BE(0) % 100;
}

export interface FlagContext {
  userId?: string;
  deviceId?: string;
  roles: string[];
  platform?: string;
  locale?: string;
  plan?: string;
  appVersion?: string;
}

/** Bayroqni baholash: o'chirilgan → false; userIds ro'yxatida → true; targeting filtrlari; keyin rollout %. */
export function evaluateFlag(
  flag: Pick<FlagRow, 'key' | 'enabled' | 'rolloutPercent' | 'targeting'>,
  ctx: FlagContext,
): boolean {
  if (!flag.enabled) return false;
  const t = (flag.targeting as Partial<Targeting> | null) ?? {};
  if (ctx.userId && t.userIds?.includes(ctx.userId)) return true;
  if (t.platforms?.length && (!ctx.platform || !(t.platforms as string[]).includes(ctx.platform)))
    return false;
  if (t.locales?.length && (!ctx.locale || !(t.locales as string[]).includes(ctx.locale)))
    return false;
  if (t.plans?.length && (!ctx.plan || !(t.plans as string[]).includes(ctx.plan))) return false;
  if (t.roles?.length && !t.roles.some((r) => ctx.roles.includes(r))) return false;
  if (t.minAppVersion && (!ctx.appVersion || compareVersions(ctx.appVersion, t.minAppVersion) < 0))
    return false;
  if (flag.rolloutPercent >= 100) return true;
  if (flag.rolloutPercent <= 0) return false;
  const subject = ctx.userId ?? ctx.deviceId;
  if (!subject) return false;
  return rolloutBucket(flag.key, subject) < flag.rolloutPercent;
}

/**
 * Tizim: holat (DB, Redis, Meilisearch, S3, navbatlar, SMS, saqlash hajmi), muvaffaqiyatsiz joblarni qayta ishga
 * tushirish, funksiya bayroqlari (+ ochiq `GET /flags`), ilova versiyasi talabi (+ ochiq `GET /app-version`).
 */
@ApiTags('admin-ops')
@ApiBearerAuth()
@Controller()
export class AdminOpsController {
  private s3?: S3Client;
  private flagsCache: { at: number; rows: FlagRow[] } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueRegistry,
    private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  // ---------------------------------------------------------------- holat

  /** `useResource('services')`. */
  @RequirePermission('ops.view')
  @Get('admin/services')
  services(): Promise<Health[]> {
    return cached(this.redis, 'ops:services', 15, async () => {
      const uptime = Math.round(process.uptime());
      const meiliUrl = this.config.get('MEILI_URL');
      const results = await Promise.all([
        probe('postgres', () => this.prisma.$queryRaw`SELECT 1`),
        probe('redis', () => this.redis.ping()),
        meiliUrl
          ? probe('meilisearch', async () => {
              const r = await fetch(new URL('/health', meiliUrl), {
                signal: AbortSignal.timeout(3000),
              });
              if (!r.ok) throw new Error(`HTTP ${r.status}`);
            })
          : Promise.resolve<Health>({
              name: 'meilisearch',
              status: 'not_configured',
              latencyMs: 0,
              uptime: 0,
            }),
        this.config.get('S3_ACCESS_KEY_ID')
          ? probe('storage', () =>
              this.s3Client().send(
                new HeadBucketCommand({ Bucket: this.config.get('S3_BUCKET_MEDIA') }),
              ),
            )
          : Promise.resolve<Health>({
              name: 'storage',
              status: 'not_configured',
              latencyMs: 0,
              uptime: 0,
            }),
        probe(
          'queues',
          async () => {
            const workers = await this.queues.get(QUEUES.mediaProcessing).getWorkersCount();
            if (!workers) throw new Error('worker ulanmagan');
          },
          'degraded',
        ),
      ]);
      return results.map((r) =>
        r.name === 'postgres' ? { ...r, detail: `api uptime ${uptime}s` } : r,
      );
    });
  }

  /** `useResource('queues')` — BullMQ hisoblagichlari. */
  @RequirePermission('ops.view')
  @Get('admin/queues')
  async queueStats() {
    return Promise.all(
      KNOWN_QUEUES.map(async (name) => {
        try {
          const q = this.queues.get(name);
          const [c, workers] = await withTimeout(
            Promise.all([
              q.getJobCounts('waiting', 'active', 'failed', 'delayed', 'completed', 'paused'),
              q.getWorkersCount(),
            ]),
            3000,
          );
          return {
            name,
            waiting: (c.waiting ?? 0) + (c.paused ?? 0),
            active: c.active ?? 0,
            failed: c.failed ?? 0,
            delayed: c.delayed ?? 0,
            completed: c.completed ?? 0,
            workers,
          };
        } catch {
          return {
            name,
            waiting: 0,
            active: 0,
            failed: 0,
            delayed: 0,
            completed: 0,
            workers: 0,
            error: 'unavailable',
          };
        }
      }),
    );
  }

  /** `useResource('failedJobs')` — har navbatdan oxirgi 50 ta. Xato matni 300 belgigacha (maxfiy ma'lumot bo'lmasligi uchun data berilmaydi). */
  @RequirePermission('ops.view')
  @Get('admin/failedJobs')
  async failedJobs() {
    const out: Array<{
      id: string;
      queue: string;
      target: string;
      error: string;
      attempts: number;
      failedAt: string;
    }> = [];
    await Promise.all(
      KNOWN_QUEUES.map(async (name) => {
        try {
          const jobs = await withTimeout(this.queues.get(name).getFailed(0, 49), 3000);
          for (const j of jobs) {
            if (!j?.id) continue;
            out.push({
              id: `${name}:${j.id}`,
              queue: name,
              target: j.name,
              error: (j.failedReason ?? '').slice(0, 300),
              attempts: j.attemptsMade,
              failedAt: new Date(j.finishedOn ?? j.timestamp).toISOString(),
            });
          }
        } catch {
          // navbat mavjud emas yoki Redis ishlamaydi
        }
      }),
    );
    return out.sort((a, b) => b.failedAt.localeCompare(a.failedAt)).slice(0, 200);
  }

  @RequirePermission('ops.manage')
  @Audit('ops.job.retry', { entityType: 'job', entityIdParam: 'id' })
  @Post('admin/failedJobs/:id/retry')
  @HttpCode(200)
  async retry(@Param('id') id: string) {
    const [queue, ...rest] = id.split(':');
    const jobId = rest.join(':');
    if (!queue || !jobId || !isKnownQueue(queue))
      throw Errors.badRequest('VALIDATION_ERROR', "Noto'g'ri job identifikatori");
    const job = await this.queues.get(queue).getJob(jobId);
    if (!job) throw Errors.notFound('Job topilmadi');
    if (!(await job.isFailed())) throw Errors.conflict('JOB_NOT_FAILED', 'Job xato holatida emas');
    await job.retry('failed');
    return { id, retried: true };
  }

  /** `useResource('sms')` — sms_logs bo'yicha 24 soatlik statistika; balans — provayder API'si bo'lsa (Eskiz). */
  @RequirePermission('ops.view')
  @Get('admin/sms')
  async sms() {
    const rows = await this.prisma.$queryRaw<
      Array<{ provider: string; total: bigint; delivered: bigint; failed: bigint }>
    >`
      SELECT provider, count(*) AS total, count(*) FILTER (WHERE status IN ('sent','delivered')) AS delivered, count(*) FILTER (WHERE status = 'failed') AS failed
      FROM sms_logs WHERE created_at >= now() - interval '24 hours' GROUP BY 1`;
    const providers = new Set<string>([
      ...this.config.get('SMS_PROVIDERS'),
      ...rows.map((r) => r.provider),
    ]);
    return Promise.all(
      [...providers].map(async (provider) => {
        const r = rows.find((x) => x.provider === provider);
        const total = Number(r?.total ?? 0n);
        const rate = total ? Number(r?.delivered ?? 0n) / total : 1;
        return {
          provider,
          deliveryRate: Math.round(rate * 1000) / 1000,
          sent24h: total,
          balanceUzs: provider === 'eskiz' ? await this.eskizBalance() : null,
          status: rate >= 0.9 ? 'healthy' : rate >= 0.6 ? 'degraded' : 'down',
        };
      }),
    );
  }

  /** Saqlash hajmi — media_assets bo'yicha (bucket'dagi obyektlarni sanash qimmat; DB yozuvlari manba). */
  @RequirePermission('ops.view')
  @Get('admin/storage')
  storage() {
    return cached(this.redis, 'ops:storage', 300, async () => {
      const rows = await this.prisma.$queryRaw<
        Array<{ bucket: string; bytes: bigint | null; n: bigint }>
      >`
        SELECT bucket, sum(size_bytes) AS bytes, count(*) AS n FROM media_assets WHERE deleted_at IS NULL GROUP BY 1 ORDER BY 2 DESC NULLS LAST`;
      return rows.map((r) => ({
        bucket: r.bucket,
        bytes: Number(r.bytes ?? 0n),
        objects: Number(r.n),
        costUsd: null,
      }));
    });
  }

  private async eskizBalance(): Promise<number | null> {
    const email = this.config.get('ESKIZ_EMAIL');
    const password = this.config.get('ESKIZ_PASSWORD');
    if (!email || !password) return null;
    return cached(this.redis, 'ops:eskiz-balance', 600, async () => {
      try {
        const base = this.config.get('ESKIZ_API_URL');
        const form = new FormData();
        form.set('email', email);
        form.set('password', password);
        const login = await fetch(`${base}/auth/login`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(5000),
        });
        const token = ((await login.json()) as { data?: { token?: string } }).data?.token;
        if (!token) return null;
        const r = await fetch(`${base}/user/get-limit`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(5000),
        });
        const body = (await r.json()) as { data?: { balance?: number } };
        return typeof body.data?.balance === 'number' ? body.data.balance : null;
      } catch {
        return null;
      }
    });
  }

  private s3Client(): S3Client {
    this.s3 ??= new S3Client({
      endpoint: this.config.get('S3_ENDPOINT'),
      region: this.config.get('S3_REGION'),
      forcePathStyle: this.config.get('S3_FORCE_PATH_STYLE'),
      credentials: {
        accessKeyId: this.config.get('S3_ACCESS_KEY_ID'),
        secretAccessKey: this.config.get('S3_SECRET_ACCESS_KEY'),
      },
    });
    return this.s3;
  }

  // ---------------------------------------------------------------- funksiya bayroqlari

  /** `useResource('flags')` — featureFlagSchema (+ roles/userIds/minAppVersion targeting). */
  @RequirePermission('ops.view')
  @Get('admin/flags')
  async flags(): Promise<FeatureFlag[]> {
    const rows = await this.prisma.featureFlag.findMany({ orderBy: { key: 'asc' } });
    return rows.map(flagView);
  }

  @RequirePermission('flags.manage')
  @Audit('flag.create', { entityType: 'feature_flag' })
  @Post('admin/flags')
  @ApiZodBody(featureFlagUpsertSchema)
  async createFlag(
    @ZodBody(featureFlagUpsertSchema) b: z.infer<typeof featureFlagUpsertSchema>,
    @CurrentUser() user: AuthUser,
  ): Promise<FeatureFlag> {
    if (await this.prisma.featureFlag.findUnique({ where: { key: b.key } }))
      throw Errors.conflict('FLAG_EXISTS', 'Bu kalitli bayroq mavjud');
    const row = await this.prisma.featureFlag.create({
      data: {
        key: b.key,
        description: b.description,
        enabled: b.enabled,
        isPublic: b.public,
        rolloutPercent: b.rolloutPercent,
        targeting: b.targeting,
        updatedById: user.id,
      },
    });
    this.flagsCache = null;
    return flagView(row);
  }

  @RequirePermission('flags.manage')
  @Audit('flag.update', { entityType: 'feature_flag', entityIdParam: 'key' })
  @Patch('admin/flags/:key')
  @ApiZodBody(featureFlagPatchSchema)
  async updateFlag(
    @Param('key') key: string,
    @ZodBody(featureFlagPatchSchema) b: z.infer<typeof featureFlagPatchSchema>,
    @CurrentUser() user: AuthUser,
  ): Promise<FeatureFlag> {
    const cur = await this.prisma.featureFlag.findUnique({ where: { key } });
    if (!cur) throw Errors.notFound('Bayroq topilmadi');
    const targeting = b.targeting
      ? { ...((cur.targeting as object | null) ?? {}), ...b.targeting }
      : undefined;
    const { public: isPublic, ...rest } = b;
    const row = await this.prisma.featureFlag.update({
      where: { key },
      data: {
        ...rest,
        ...(isPublic === undefined ? {} : { isPublic }),
        targeting,
        updatedById: user.id,
      },
    });
    this.flagsCache = null;
    return flagView(row);
  }

  @RequirePermission('flags.manage')
  @Audit('flag.delete', { entityType: 'feature_flag', entityIdParam: 'key' })
  @Delete('admin/flags/:key')
  @HttpCode(204)
  async deleteFlag(@Param('key') key: string) {
    const r = await this.prisma.featureFlag.deleteMany({ where: { key } });
    if (!r.count) throw Errors.notFound('Bayroq topilmadi');
    this.flagsCache = null;
  }

  /**
   * Mijozlar uchun bayroqlar: `{ flags: { key: boolean } }`. Ochiq (kirmagan foydalanuvchi — deviceId bo'yicha rollout),
   * token bo'lsa foydalanuvchi id, rollari va tarifi hisobga olinadi. Yoqilmagan ochiq bayroqlar `false` bilan qaytadi.
   * SEC2-N13: faqat `public` deb belgilangan bayroqlar (ichki/eksperimental bayroq nomlari oshkor qilinmaydi).
   */
  @Public()
  @GuestAllowed()
  @SkipThrottle()
  @Get('flags')
  @ApiZodQuery(flagsEvaluateQuerySchema)
  async evaluate(
    @ZodQuery(flagsEvaluateQuerySchema) q: z.infer<typeof flagsEvaluateQuerySchema>,
    @CurrentUser() user?: AuthUser,
  ) {
    if (!this.flagsCache || Date.now() - this.flagsCache.at > 30_000) {
      // O'chirilgan ochiq bayroqlar ham qaytariladi (`false`): aks holda klient standart qiymatni ishlatardi va admin
      // "Flags" sahifasida o'chirish ta'sir qilmasdi (kill switch).
      this.flagsCache = {
        at: Date.now(),
        rows: await this.prisma.featureFlag.findMany({ where: { isPublic: true } }),
      };
    }
    let plan: string | undefined;
    if (
      user &&
      this.flagsCache.rows.some(
        (f) => ((f.targeting as Partial<Targeting> | null)?.plans?.length ?? 0) > 0,
      )
    ) {
      const sub = await this.prisma.subscription.findFirst({
        where: { userId: user.id, status: { in: ['active', 'trialing', 'past_due'] } },
        select: { plan: { select: { code: true } } },
      });
      plan = sub?.plan.code ?? 'free';
    }
    const ctx: FlagContext = {
      userId: user?.id,
      deviceId: q.deviceId,
      roles: user?.roles ?? [],
      platform: q.platform,
      locale: q.locale,
      appVersion: q.appVersion,
      plan: plan ?? (user ? 'free' : undefined),
    };
    const flags: Record<string, boolean> = {};
    for (const f of this.flagsCache.rows) flags[f.key] = evaluateFlag(f, ctx);
    return { flags };
  }

  // ---------------------------------------------------------------- ilova versiyasi

  /** Mijozlar ishga tushganda: minimal qo'llab-quvvatlanadigan versiya (app_versions jadvali), majburiy yangilash. */
  @Public()
  @GuestAllowed()
  @SkipThrottle()
  @Get('app-version')
  @ApiZodQuery(versionQuery)
  async appVersion(
    @ZodQuery(versionQuery) q: z.infer<typeof versionQuery>,
  ): Promise<AppVersionGate> {
    const row = await this.prisma.appVersion.findFirst({
      where: { platform: q.platform, isActive: true },
    });
    const min = row?.minSupportedVersion ?? '0.0.0';
    const latest = row?.latestVersion ?? null;
    const below = q.version ? compareVersions(q.version, min) < 0 : false;
    return {
      platform: q.platform,
      minSupported: min,
      latest,
      forceUpdate: row?.forceUpdate ?? false,
      updateRequired: below,
      updateAvailable: !!(q.version && latest && compareVersions(q.version, latest) < 0),
      storeUrl: row?.storeUrl ?? null,
    };
  }

  @RequirePermission('ops.view')
  @Get('admin/app-versions')
  async appVersions() {
    const rows = await this.prisma.appVersion.findMany({ orderBy: { platform: 'asc' } });
    return rows.map((r) => ({
      platform: r.platform,
      minSupported: r.minSupportedVersion,
      latest: r.latestVersion,
      forceUpdate: r.forceUpdate,
      storeUrl: r.storeUrl,
      isActive: r.isActive,
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  @RequirePermission('ops.manage')
  @StepUp(600)
  @Audit('app_version.update', { entityType: 'app_version' })
  @Put('admin/app-versions')
  @ApiZodBody(appVersionUpsertSchema)
  async setAppVersion(
    @ZodBody(appVersionUpsertSchema) b: z.infer<typeof appVersionUpsertSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    if (compareVersions(b.latest, b.minSupported) < 0)
      throw Errors.badRequest('VALIDATION_ERROR', "latest >= minSupported bo'lishi kerak");
    const data = {
      latestVersion: b.latest,
      minSupportedVersion: b.minSupported,
      forceUpdate: b.forceUpdate,
      storeUrl: b.storeUrl ?? null,
      releaseNotesI18n: b.releaseNotes ? { 'uz-Latn': b.releaseNotes } : undefined,
      isActive: true,
      updatedById: user.id,
    };
    await this.prisma.appVersion.upsert({
      where: { platform: b.platform },
      create: { platform: b.platform, ...data },
      update: data,
    });
    return (await this.appVersions()).find((r) => r.platform === b.platform);
  }

  /** Qulaylik uchun: `?queue=` bo'yicha bitta navbatning hisoblagichlari (UI polling). */
  @RequirePermission('ops.view')
  @Get('admin/queues/one')
  async oneQueue(@Query('queue') queue: string) {
    if (!queue || !isKnownQueue(queue))
      throw Errors.badRequest('VALIDATION_ERROR', "Noma'lum navbat");
    return (await this.queueStats()).find((x) => x.name === queue);
  }
}

function flagView(r: FlagRow): FeatureFlag & { targeting: Targeting } {
  const t = (r.targeting as Partial<Targeting> | null) ?? {};
  return {
    key: r.key,
    description: r.description ?? '',
    enabled: r.enabled,
    public: r.isPublic,
    rolloutPercent: r.rolloutPercent,
    targeting: {
      platforms: t.platforms ?? [],
      locales: t.locales ?? [],
      plans: t.plans ?? [],
      roles: t.roles ?? [],
      userIds: t.userIds ?? [],
      minAppVersion: t.minAppVersion ?? null,
    },
    updatedAt: r.updatedAt.toISOString(),
  };
}

async function probe(
  name: string,
  fn: () => Promise<unknown>,
  failStatus: 'down' | 'degraded' = 'down',
): Promise<Health> {
  const started = Date.now();
  try {
    await withTimeout(fn(), 3000);
    const latencyMs = Date.now() - started;
    return { name, status: latencyMs > 1000 ? 'degraded' : 'healthy', latencyMs, uptime: 1 };
  } catch (err) {
    return {
      name,
      status: failStatus,
      latencyMs: Date.now() - started,
      uptime: 0,
      detail: String((err as Error)?.message ?? err).slice(0, 120),
    };
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms).unref()),
  ]);
}
