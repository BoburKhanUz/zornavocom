import { Inject, Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { UnrecoverableError, Worker, type Job } from 'bullmq';
import type { Redis } from 'ioredis';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Logger } from 'pino';
import {
  JOB_QUEUE,
  jobPayloadSchemas,
  JOBS,
  QUEUES,
  type JobName,
  type ParsedJobPayload,
  type WorkerQueueName,
} from '@zornavo/shared';
import { WorkerConfig } from '../config/worker-config.service';
import { errorMessage, PermanentJobError } from './errors';
import { LOGGER } from './logger';
import { reportException, reportJobFailure } from './observability';
import { WorkerMetrics } from './metrics';
import { BULL_CONNECTION, QueueService } from './queues';

export interface JobContext {
  job: Pick<Job, 'id' | 'name' | 'attemptsMade' | 'opts' | 'queueName' | 'timestamp'> & {
    updateProgress?: Job['updateProgress'];
  };
  log: Logger;
  /** Vazifa uchun vaqtinchalik papka (WORK_DIR ichida); vazifa tugagach (xato bo'lsa ham) o'chiriladi. */
  workDir(): Promise<string>;
}

export type JobHandler<N extends JobName = JobName> = (
  data: ParsedJobPayload<N>,
  ctx: JobContext,
) => Promise<unknown>;
export type JobHandlers = { [N in JobName]?: JobHandler<N> };

/** Har bir processor (media, notifications, ...) o'z vazifa nomlari uchun handler beradi. */
export interface QueueProcessor {
  handlers(): JobHandlers;
}
export const QUEUE_PROCESSORS = Symbol('QUEUE_PROCESSORS');

/** Media navbatida vazifa uzoq davom etadi (ffmpeg): lock muddati katta, BullMQ uni avtomatik yangilaydi. */
/** Bir sutkadan beri tegilmagan ish papkasi — uzilib qolgan vazifaniki (eng uzun vazifa ham bundan ancha qisqa). */
const WORK_DIR_STALE_MS = 24 * 3600_000;
const WORK_DIR_SWEEP_MS = 6 * 3600_000;

const LOCK_DURATION_MS: Partial<Record<WorkerQueueName, number>> = {
  [QUEUES.mediaProcessing]: 5 * 60_000,
  [QUEUES.privacy]: 2 * 60_000,
};

/**
 * BullMQ worker'larini yaratadi va boshqaradi: payload validatsiyasi (Zod), metrikalar, strukturali log,
 * vaqtinchalik papkalar, dead-letter (barcha urinishlar tugaganda yoki qaytarib bo'lmaydigan xatoda).
 */
@Injectable()
export class JobRunner implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly handlers = new Map<string, JobHandler>();
  private readonly workers: Worker[] = [];
  private readonly connections: Redis[] = [];
  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(QUEUE_PROCESSORS) processors: QueueProcessor[],
    @Inject(BULL_CONNECTION) private readonly connection: Redis,
    @Inject(LOGGER) private readonly logger: Logger,
    private readonly queues: QueueService,
    private readonly metrics: WorkerMetrics,
    private readonly config: WorkerConfig,
  ) {
    for (const p of processors) {
      for (const [name, handler] of Object.entries(p.handlers())) {
        if (this.handlers.has(name)) throw new Error(`Vazifa uchun ikki handler: ${name}`);
        this.handlers.set(name, handler as JobHandler);
      }
    }
  }

  hasHandler(name: JobName): boolean {
    return this.handlers.has(name);
  }

  handlerNames(): string[] {
    return [...this.handlers.keys()];
  }

  async onApplicationBootstrap(): Promise<void> {
    if (process.env.WORKER_DISABLE_CONSUMERS === 'true') return;
    await mkdir(this.config.get('WORK_DIR'), { recursive: true });
    await this.sweepWorkDir();
    this.sweepTimer = setInterval(() => void this.sweepWorkDir(), WORK_DIR_SWEEP_MS);
    this.sweepTimer.unref();
    const enabled = this.config.get('WORKER_QUEUE_SET');
    for (const queue of enabled) {
      if (queue === QUEUES.deadLetter) continue; // DLQ'ni odam ko'rib chiqadi — iste'molchi yo'q
      const names = [...this.handlers.keys()].filter((n) => JOB_QUEUE[n as JobName] === queue);
      if (!names.length) continue;
      const concurrency =
        queue === QUEUES.mediaProcessing
          ? this.config.get('WORKER_MEDIA_CONCURRENCY')
          : this.config.get('WORKER_CONCURRENCY');
      // Tashqaridan berilgan ulanishni BullMQ yopmaydi — har bir worker'ning nusxasi `onModuleDestroy`da yopiladi.
      const connection = this.connection.duplicate();
      this.connections.push(connection);
      const worker = new Worker(queue, (job) => this.process(job), {
        connection,
        concurrency,
        lockDuration: LOCK_DURATION_MS[queue] ?? 60_000,
        maxStalledCount: 2,
        autorun: true,
      });
      worker.on('failed', (job, err) => void this.onFailed(job, err));
      worker.on('error', (err) => {
        this.logger.error({ queue, err: errorMessage(err) }, 'worker xatosi');
        reportException(err, { tags: { queue, kind: 'worker_error' } });
      });
      this.workers.push(worker);
      this.logger.info({ queue, concurrency, jobs: names }, 'navbat tinglanmoqda');
    }
  }

  /**
   * Vazifa papkasi odatda o'zi o'chadi (`process` → finally). Worker majburan to'xtatilsa (OOM, server o'chishi)
   * papka diskda qoladi — bir sutkadan eskilari shu yerda yig'ishtiriladi, disk to'lib qolmasin.
   */
  async sweepWorkDir(now = Date.now()): Promise<number> {
    const base = this.config.get('WORK_DIR');
    let removed = 0;
    for (const name of await readdir(base).catch(() => [] as string[])) {
      if (!name.startsWith('zv-')) continue;
      const path = join(base, name);
      const info = await stat(path).catch(() => null);
      if (!info?.isDirectory() || now - info.mtimeMs < WORK_DIR_STALE_MS) continue;
      await rm(path, { recursive: true, force: true }).then(
        () => removed++,
        (err) => this.logger.warn({ path, err: errorMessage(err) }, "eski ish papkasi o'chmadi"),
      );
    }
    if (removed) this.logger.info({ removed }, "eski ish papkalari o'chirildi");
    return removed;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    // Faol vazifalar tugashini kutadi (docker stop_grace_period); tugamaganlari stalled bo'lib qayta bajariladi.
    await Promise.all(this.workers.map((w) => w.close().catch(() => undefined)));
    await Promise.all(this.connections.map((c) => c.quit().catch(() => c.disconnect())));
    this.workers.length = 0;
    this.connections.length = 0;
  }

  /** Bitta vazifani bajarish (testlarda to'g'ridan-to'g'ri chaqiriladi). */
  async process(job: Job | (JobContext['job'] & { data: unknown })): Promise<unknown> {
    const name = job.name as JobName;
    const queue = job.queueName;
    const log = this.logger.child({
      queue,
      job: name,
      jobId: job.id,
      attempt: job.attemptsMade + 1,
    });
    const handler = this.handlers.get(name);
    if (!handler) throw new PermanentJobError('UNKNOWN_JOB', `noma'lum vazifa: ${name}`);
    const schema = jobPayloadSchemas[name];
    const parsed = schema.safeParse((job as { data: unknown }).data);
    if (!parsed.success) {
      throw new PermanentJobError(
        'INVALID_PAYLOAD',
        parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      );
    }
    const dirs: string[] = [];
    const ctx: JobContext = {
      job,
      log,
      workDir: async () => {
        const base = this.config.get('WORK_DIR');
        const dir = await mkdtemp(join(base, `zv-${queue}-${randomBytes(4).toString('hex')}-`));
        dirs.push(dir);
        return dir;
      },
    };
    const end = this.metrics.jobDuration.startTimer({ queue, job: name });
    const started = Date.now();
    try {
      const result = await handler(parsed.data as never, ctx);
      this.metrics.jobs.inc({ queue, job: name, status: 'completed' });
      log.info({ ms: Date.now() - started }, 'vazifa bajarildi');
      return result;
    } catch (err) {
      log.warn(
        {
          ms: Date.now() - started,
          err: errorMessage(err),
          permanent: err instanceof UnrecoverableError,
        },
        'vazifa xatosi',
      );
      throw err;
    } finally {
      end();
      await Promise.all(
        dirs.map((d) => rm(d, { recursive: true, force: true }).catch(() => undefined)),
      );
    }
  }

  /** Oxirgi urinish yoki qaytarib bo'lmaydigan xato — dead-letter navbatiga; aks holda — qayta urinish. */
  async onFailed(job: Job | undefined, err: Error): Promise<void> {
    if (!job) return;
    const queue = job.queueName;
    const name = job.name;
    const maxAttempts = job.opts.attempts ?? 1;
    const final =
      err instanceof UnrecoverableError ||
      err.name === 'UnrecoverableError' ||
      job.attemptsMade >= maxAttempts;
    if (!final) {
      this.metrics.jobs.inc({ queue, job: name, status: 'retry' });
      return;
    }
    this.metrics.jobs.inc({ queue, job: name, status: 'failed' });
    this.metrics.deadLetters.inc({ queue, job: name });
    // Kuzatuv tizimiga faqat yakuniy xato (qayta urinishlar shovqin emas); payload yuborilmaydi.
    reportJobFailure(job, err);
    try {
      await this.queues.add(
        JOBS.deadLetter,
        {
          queue,
          jobId: job.id ?? null,
          jobName: name,
          data: job.data,
          failedReason: errorMessage(err, 2000),
          attemptsMade: job.attemptsMade,
          failedAt: new Date().toISOString(),
        },
        { jobId: `dlq-${queue}-${job.id ?? randomBytes(6).toString('hex')}-${job.attemptsMade}` },
      );
      this.logger.error(
        { queue, job: name, jobId: job.id, attempts: job.attemptsMade, err: errorMessage(err) },
        "vazifa dead-letter navbatiga o'tdi",
      );
    } catch (e) {
      this.logger.error(
        { queue, job: name, jobId: job.id, err: errorMessage(e) },
        "dead-letter navbatiga yozib bo'lmadi",
      );
    }
  }
}
