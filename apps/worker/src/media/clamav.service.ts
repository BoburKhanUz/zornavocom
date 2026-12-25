import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { QUEUES } from '@zornavo/shared';
import type { Redis } from 'ioredis';
import { constants } from 'node:fs';
import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { Logger } from 'pino';
import { REDIS } from '../../../api/src/redis/redis.module';
import { errorMessage } from '../common/errors';
import { LOGGER } from '../common/logger';
import { WorkerMetrics } from '../common/metrics';
import { WorkerConfig } from '../config/worker-config.service';
import { ClamdScanner, DisabledScanner, type MalwareScanner, type ScanResult } from './clamav';
import type { ClamavDbInfo } from './clamav-db';
import { ClamavUpdater, type UpdateStatus } from './clamav-updater';
import { ClamdSupervisor, type ClamdState } from './clamd-supervisor';
import { CachingScanner, type CacheStore, type VersionedScanner } from './scan-cache';

export type ClamavMode = 'disabled' | 'daemon' | 'ondemand';

/** Imzo bazasi shundan eski bo'lsa worker /health `degraded` (konteyner qayta ishga tushirilmaydi). */
export const CLAMAV_DB_STALE_MS = 3 * 24 * 3600_000;
/** clamd INSTREAM chegarasi, MB (renderClamdConf izohiga qarang). */
export const CLAMD_STREAM_MAX_MB = 2000;
/** Yangilash muddatini tekshirish taymeri (freshclam o'zi faqat muddati kelganda ishga tushadi). */
const UPDATE_TICK_MS = 10 * 60_000;
const STATES: ClamdState[] = ['stopped', 'starting', 'ready', 'stopping'];

export interface ClamavHealth {
  mode: ClamavMode;
  state?: ClamdState;
  dbVersion?: number | null;
  dbBuiltAt?: string | null;
  dbAgeHours?: number | null;
  /** ondemand: baza yo'q yoki 3 kundan eski — /health `degraded`. */
  stale: boolean;
}

async function findExecutable(p: string): Promise<string | null> {
  const candidates = p.includes('/')
    ? [p]
    : (process.env.PATH ?? '/usr/bin:/bin').split(delimiter).map((d) => join(d, p));
  for (const c of candidates) {
    if (
      await access(c, constants.X_OK).then(
        () => true,
        () => false,
      )
    )
      return c;
  }
  return null;
}

/**
 * ondemand rejimi ishga tushishdan oldin: clamd/freshclam bajariladigan va CLAMAV_DB_DIR yoziladigan bo'lishi shart.
 * Aks holda worker aniq xato bilan to'xtaydi (fayllar tekshiruvsiz qolib ketmasin).
 */
export async function assertOndemandReady(o: {
  clamdPath: string;
  freshclamPath: string;
  dbDir: string;
}): Promise<void> {
  const problems: string[] = [];
  if (!(await findExecutable(o.clamdPath)))
    problems.push(`CLAMD_PATH: "${o.clamdPath}" topilmadi yoki bajarilmaydi`);
  if (!(await findExecutable(o.freshclamPath)))
    problems.push(`FRESHCLAM_PATH: "${o.freshclamPath}" topilmadi yoki bajarilmaydi`);
  try {
    await mkdir(o.dbDir, { recursive: true });
    const probe = join(o.dbDir, `.zornavo-write-test-${process.pid}`);
    await writeFile(probe, 'ok');
    await rm(probe, { force: true });
  } catch (err) {
    problems.push(
      `CLAMAV_DB_DIR: "${o.dbDir}" ga yozib bo'lmadi (${errorMessage(err, 200)}) — doimiy volume ulang va egasi worker foydalanuvchisi bo'lsin`,
    );
  }
  if (problems.length)
    throw new Error(`CLAMAV_MODE=ondemand sozlanmagan:\n  - ${problems.join('\n  - ')}`);
}

/**
 * Antivirus skanerini rejimga qarab yig'adi (MALWARE_SCANNER shu yerdan) va ondemand rejimida clamd hayot siklini,
 * imzo yangilanishini va metrikalarni boshqaradi.
 * - disabled: CLAMAV_HOST yo'q va daemon rejimi (faqat dev/test — productionda env tekshiruvi taqiqlaydi);
 * - daemon: alohida konteynerdagi clamd (TCP) + natija keshi;
 * - ondemand: worker ichidagi lazy clamd (ClamdSupervisor) + freshclam taymeri (ClamavUpdater) + natija keshi.
 */
@Injectable()
export class ClamavService implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown {
  readonly mode: ClamavMode;
  readonly scanner: MalwareScanner;
  readonly supervisor?: ClamdSupervisor;
  readonly updater?: ClamavUpdater;
  private db: ClamavDbInfo | null = null;
  private timer?: NodeJS.Timeout;
  /** Shu jarayon media navbatini tinglaydimi (yo'q bo'lsa skan ham, yangilash ham kerak emas). */
  private readonly scansHere: boolean;

  constructor(
    private readonly config: WorkerConfig,
    private readonly metrics: WorkerMetrics,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    this.scansHere = config.get('WORKER_QUEUE_SET').has(QUEUES.mediaProcessing);
    const requested = config.get('CLAMAV_MODE');
    const log = logger.child({ component: 'clamav' });
    const store: CacheStore = {
      get: (k) => redis.get(k),
      set: async (k, v, ttl) => {
        await redis.set(k, v, 'EX', ttl);
      },
    };
    const onResult = (r: ScanResult, source: 'scan' | 'cache') =>
      metrics.clamavScans.inc({
        result: r.skipped ? 'skipped' : r.clean ? 'clean' : 'infected',
        source,
      });

    if (requested === 'ondemand') {
      this.mode = 'ondemand';
      const dbDir = config.get('CLAMAV_DB_DIR');
      const runDir = join(tmpdir(), 'zornavo-clamd');
      const updater = new ClamavUpdater({
        freshclamPath: config.get('FRESHCLAM_PATH'),
        dbDir,
        runDir,
        updateIntervalMs: config.get('CLAMAV_UPDATE_HOURS') * 3600_000,
        log,
        onDatabase: (info, updated) => this.onDatabase(info, updated),
        onResult: (s: UpdateStatus) => metrics.clamavUpdates.inc({ result: s }),
      });
      const supervisor = new ClamdSupervisor({
        clamdPath: config.get('CLAMD_PATH'),
        dbDir,
        runDir,
        tempDir: join(config.get('WORK_DIR'), 'clamd-tmp'),
        idleShutdownMs: config.get('CLAMAV_IDLE_SHUTDOWN_SEC') * 1000,
        startTimeoutMs: config.get('CLAMAV_START_TIMEOUT_SEC') * 1000,
        maxThreads: Math.min(Math.max(config.get('WORKER_MEDIA_CONCURRENCY'), 1), 4),
        streamMaxMb: CLAMD_STREAM_MAX_MB,
        ensureDatabase: () => updater.ensureDatabase(),
        log,
        hooks: {
          onState: (s) => {
            for (const st of STATES) metrics.clamdState.set({ state: st }, st === s ? 1 : 0);
          },
          onReady: (sec) => {
            metrics.clamdStartSeconds.observe(sec);
            metrics.clamdEvents.inc({ event: 'start' });
          },
          onStartFailed: () => metrics.clamdEvents.inc({ event: 'start_failed' }),
          onCrash: () => metrics.clamdEvents.inc({ event: 'crash' }),
          onIdleStop: () => metrics.clamdEvents.inc({ event: 'idle_stop' }),
        },
      });
      for (const st of STATES) metrics.clamdState.set({ state: st }, st === 'stopped' ? 1 : 0);
      const timeoutMs = config.get('CLAMAV_TIMEOUT_MS');
      const inner: VersionedScanner = {
        scanFile: (path) =>
          supervisor.use((addr) => new ClamdScanner(addr, timeoutMs).scanFile(path)),
        // clamd ishlayotgan bo'lsa — u yuklagan versiya; aks holda diskdagi baza (clamd ishga tushsa aynan shuni yuklaydi).
        currentDbVersion: async () =>
          supervisor.state === 'ready'
            ? await supervisor.loadedVersion()
            : ((await updater.info())?.version ?? null),
      };
      this.supervisor = supervisor;
      this.updater = updater;
      this.scanner = new CachingScanner(inner, store, log, onResult);
      if (config.get('CLAMAV_HOST'))
        log.warn("CLAMAV_MODE=ondemand: CLAMAV_HOST e'tiborga olinmaydi");
    } else if (config.get('CLAMAV_HOST')) {
      this.mode = 'daemon';
      const daemon = new ClamdScanner(
        { host: config.get('CLAMAV_HOST'), port: config.get('CLAMAV_PORT') },
        config.get('CLAMAV_TIMEOUT_MS'),
      );
      const inner: VersionedScanner = {
        scanFile: (p) => daemon.scanFile(p),
        currentDbVersion: () => daemon.dbVersion(),
      };
      this.scanner = new CachingScanner(inner, store, log, onResult);
    } else {
      this.mode = 'disabled';
      log.warn("CLAMAV_HOST berilmagan — antivirus tekshiruvi o'chiq (faqat dev/test)");
      this.scanner = new DisabledScanner();
    }
  }

  async onModuleInit(): Promise<void> {
    if (this.mode !== 'ondemand' || !this.scansHere) return;
    await assertOndemandReady({
      clamdPath: this.config.get('CLAMD_PATH'),
      freshclamPath: this.config.get('FRESHCLAM_PATH'),
      dbDir: this.config.get('CLAMAV_DB_DIR'),
    });
  }

  async onApplicationBootstrap(): Promise<void> {
    if (this.mode !== 'ondemand' || !this.scansHere || !this.updater) return;
    const info = await this.updater.info();
    if (info) await this.onDatabase(info, false);
    const updater = this.updater;
    const tick = () => {
      void (async () => {
        await updater.tick();
        // Umumiy volume'da boshqa replika yangilagan bo'lishi mumkin — holat (metrika, /health, clamd yangilanishi) diskdan.
        const now = await updater.info();
        if (now && now.version !== this.db?.version) await this.onDatabase(now, this.db !== null);
      })().catch((err) =>
        this.logger.error({ err: errorMessage(err) }, 'ClamAV yangilash taymeri xatosi'),
      );
    };
    tick(); // birinchi ishga tushishda baza yo'q bo'lsa darhol yuklanadi (birinchi skan uni kutadi)
    this.timer = setInterval(tick, UPDATE_TICK_MS);
    this.timer.unref();
    this.logger.info(
      {
        mode: this.mode,
        idleShutdownSec: this.config.get('CLAMAV_IDLE_SHUTDOWN_SEC'),
        updateHours: this.config.get('CLAMAV_UPDATE_HOURS'),
        dbVersion: info?.version ?? null,
      },
      'ClamAV ondemand rejimi',
    );
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.supervisor?.stop();
  }

  private async onDatabase(info: ClamavDbInfo, updated: boolean): Promise<void> {
    this.db = info;
    this.metrics.clamavDbVersion.set(info.version);
    this.metrics.clamavDbBuilt.set(Math.floor(info.builtAt.getTime() / 1000));
    // Kuzatuv uchun (admin/diagnostika; bir nechta replika umumiy ko'rinishi).
    await this.redis
      .multi()
      .set('clamav:db:version', String(info.version))
      .set('clamav:db:built_at', info.builtAt.toISOString())
      .set('clamav:db:checked_at', new Date().toISOString())
      .exec()
      .catch(() => undefined);
    // RELOAD emas (ConcurrentDatabaseReload no rejimida skanlarni bloklaydi): clamd bo'sh paytda qayta ishga tushadi.
    if (updated && this.supervisor && (await this.supervisor.refreshDatabase()) !== 'not_running')
      this.metrics.clamdEvents.inc({ event: 'db_refresh' });
  }

  health(now = Date.now()): ClamavHealth {
    if (this.mode !== 'ondemand' || !this.scansHere) return { mode: this.mode, stale: false };
    const age = this.db ? now - this.db.builtAt.getTime() : null;
    return {
      mode: this.mode,
      state: this.supervisor?.state,
      dbVersion: this.db?.version ?? null,
      dbBuiltAt: this.db?.builtAt.toISOString() ?? null,
      dbAgeHours: age === null ? null : Math.round(age / 360_000) / 10,
      stale: age === null || age > CLAMAV_DB_STALE_MS,
    };
  }
}
