import { mkdir, open, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { errorMessage } from '../common/errors';
import { run } from '../common/exec';
import { readClamavDbInfo, type ClamavDbInfo } from './clamav-db';
import { ClamdUnavailableError, type SupervisorLog } from './clamd-supervisor';

/** ClamAV rasmiy CDN talabi: freshclam soatiga bir martadan ko'p ishga tushirilmaydi. */
export const FRESHCLAM_MIN_INTERVAL_MS = 3600_000;
/** Baza umuman yo'q bo'lsa (birinchi ishga tushish, tarmoq xatosi) — qayta urinish oralig'i. */
export const FRESHCLAM_MISSING_RETRY_MS = 10 * 60_000;
/** Bir freshclam jarayoni uchun maksimal vaqt (birinchi yuklash ~110 MB). */
const FRESHCLAM_TIMEOUT_MS = 20 * 60_000;
/** Boshqa replika (umumiy volume) lock'i shu vaqtdan eski bo'lsa — tashlab ketilgan deb hisoblanadi. */
const STALE_LOCK_MS = FRESHCLAM_TIMEOUT_MS + 5 * 60_000;

const ATTEMPT_MARKER = '.zornavo-freshclam-attempt';
const LOCK_FILE = '.zornavo-freshclam.lock';

export type UpdateStatus = 'updated' | 'not_due' | 'locked' | 'failed';

/** freshclam.conf (bir martalik ishga tushirish, `-d` yo'q). Mirror — rasmiy standart (database.clamav.net). */
export function renderFreshclamConf(o: { dbDir: string }): string {
  return [
    "# Zornavo worker (CLAMAV_MODE=ondemand) — ish vaqtida yoziladi, qo'lda tahrirlamang.",
    `DatabaseDirectory ${o.dbDir}`,
    'DatabaseMirror database.clamav.net',
    'Foreground yes',
    'LogTime no',
    'LogVerbose no',
    'ConnectTimeout 30',
    'ReceiveTimeout 600',
    // Yangi baza ishlatishdan oldin sinab yuklanadi (buzilgan baza clamd'ni yiqitmasin).
    'TestDatabases yes',
    'Bytecode yes',
    '',
  ].join('\n');
}

export type FreshclamRunner = (
  cmd: string,
  args: string[],
  timeoutMs: number,
) => Promise<{ output: string }>;

const defaultRunner: FreshclamRunner = async (cmd, args, timeoutMs) => {
  const r = await run(cmd, args, { timeoutMs, maxStdoutBytes: 1024 * 1024 });
  return { output: `${r.stdout.toString('utf8')}\n${r.stderr}` };
};

export interface ClamavUpdaterOptions {
  freshclamPath: string;
  dbDir: string;
  /** freshclam.conf uchun (read-only root FS: /tmp ostida). */
  runDir: string;
  /** Muntazam yangilash oralig'i (CLAMAV_UPDATE_HOURS); kamida FRESHCLAM_MIN_INTERVAL_MS. */
  updateIntervalMs: number;
  log: SupervisorLog;
  /** Yangi baza (yoki birinchi o'qish): Redis'ga yozish, ishlayotgan clamd'ga RELOAD. */
  onDatabase?: (info: ClamavDbInfo, updated: boolean) => Promise<void> | void;
  onResult?: (status: UpdateStatus) => void;
  runner?: FreshclamRunner;
  /** Boshqa jarayon lock'ni ushlab tursa, baza paydo bo'lishini kutish (ensureDatabase). */
  lockWaitMs?: number;
  lockPollMs?: number;
}

/**
 * Imzo bazasini yangilash (doimiy daemon'siz): worker ichida taymer har `updateIntervalMs` da `freshclam` ni bir marta
 * ishga tushiradi (bazani yuklagan konteynerning o'zida — volume shu yerda; BullMQ vazifasi boshqa replikaga tushib
 * qolishi mumkin edi). Chastota volume'dagi marker fayl bo'yicha (replikalar umumiy volume'da bo'lsa ham soatiga
 * ko'pi bilan bir marta); bir vaqtda ikki freshclam ishlamasligi uchun volume'da lock fayl.
 */
export class ClamavUpdater {
  private running?: Promise<UpdateStatus>;
  private readonly runner: FreshclamRunner;

  constructor(private readonly o: ClamavUpdaterOptions) {
    this.runner = o.runner ?? defaultRunner;
  }

  get intervalMs(): number {
    return Math.max(this.o.updateIntervalMs, FRESHCLAM_MIN_INTERVAL_MS);
  }

  info(): Promise<ClamavDbInfo | null> {
    return readClamavDbInfo(this.o.dbDir);
  }

  private async lastAttempt(): Promise<number | null> {
    return stat(join(this.o.dbDir, ATTEMPT_MARKER)).then(
      (s) => s.mtimeMs,
      () => null,
    );
  }

  /** Hozir freshclam ishga tushirish mumkinmi (oxirgi urinishdan beri yetarli vaqt o'tganmi). */
  async isDue(now = Date.now()): Promise<boolean> {
    const last = await this.lastAttempt();
    if (last === null) return true;
    const hasDb = (await this.info()) !== null;
    return now - last >= (hasDb ? this.intervalMs : FRESHCLAM_MISSING_RETRY_MS);
  }

  /** Taymer: muddati kelgan bo'lsa yangilaydi. */
  async tick(): Promise<UpdateStatus> {
    if (!(await this.isDue())) return 'not_due';
    return this.update();
  }

  /** freshclam (single-flight). Chastota chegarasi har doim tekshiriladi. */
  update(): Promise<UpdateStatus> {
    if (!this.running) {
      this.running = this.doUpdate().finally(() => {
        this.running = undefined;
      });
    }
    return this.running;
  }

  private async doUpdate(): Promise<UpdateStatus> {
    if (!(await this.isDue())) return 'not_due';
    const lock = join(this.o.dbDir, LOCK_FILE);
    if (!(await this.acquireLock(lock))) {
      this.o.onResult?.('locked');
      return 'locked';
    }
    const before = await this.info();
    try {
      // Urinish vaqti (muvaffaqiyatsiz bo'lsa ham) — CDN'ni tez-tez so'rovlar bilan bezovta qilmaslik uchun.
      const marker = join(this.o.dbDir, ATTEMPT_MARKER);
      await writeFile(marker, new Date().toISOString());
      await mkdir(this.o.runDir, { recursive: true, mode: 0o700 });
      const conf = join(this.o.runDir, 'freshclam.conf');
      await writeFile(conf, renderFreshclamConf({ dbDir: this.o.dbDir }), { mode: 0o600 });
      const t0 = Date.now();
      await this.runner(
        this.o.freshclamPath,
        [`--config-file=${conf}`, `--datadir=${this.o.dbDir}`, '--stdout', '--no-warnings'],
        FRESHCLAM_TIMEOUT_MS,
      );
      const after = await this.info();
      if (!after) throw new Error("freshclam tugadi, lekin baza to'liq emas (main/daily yo'q)");
      const updated = !before || before.version !== after.version;
      this.o.log.info(
        {
          version: after.version,
          builtAt: after.builtAt.toISOString(),
          updated,
          seconds: Math.round((Date.now() - t0) / 1000),
        },
        'ClamAV imzolari tekshirildi',
      );
      await this.o.onDatabase?.(after, updated);
      this.o.onResult?.('updated');
      return 'updated';
    } catch (err) {
      this.o.log.error({ err: errorMessage(err, 500) }, 'freshclam muvaffaqiyatsiz');
      this.o.onResult?.('failed');
      return 'failed';
    } finally {
      await rm(lock, { force: true }).catch(() => undefined);
    }
  }

  private async acquireLock(path: string): Promise<boolean> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const fh = await open(path, 'wx');
        await fh.writeFile(`${process.pid} ${new Date().toISOString()}\n`);
        await fh.close();
        return true;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
        const s = await stat(path).catch(() => null);
        if (s && Date.now() - s.mtimeMs > STALE_LOCK_MS) {
          this.o.log.warn({ path }, "eski freshclam lock fayli o'chirildi");
          await rm(path, { force: true });
          continue;
        }
        return false;
      }
    }
    return false;
  }

  /**
   * clamd ishga tushishidan oldin: baza bo'lmasa freshclam kutiladi (birinchi skan). Baza baribir bo'lmasa —
   * `ClamdUnavailableError` (vazifa keyinroq qayta uriniladi; fayl tekshiruvsiz o'tkazilmaydi).
   */
  async ensureDatabase(): Promise<void> {
    if (await this.info()) return;
    const status = await this.update();
    if (status === 'locked') {
      // Boshqa replika yuklayapti — baza paydo bo'lishini kutamiz.
      const until = Date.now() + (this.o.lockWaitMs ?? FRESHCLAM_TIMEOUT_MS);
      while (Date.now() < until && !(await this.info())) {
        if (
          !(await stat(join(this.o.dbDir, LOCK_FILE)).then(
            () => true,
            () => false,
          ))
        )
          break;
        await new Promise((r) => setTimeout(r, this.o.lockPollMs ?? 5000));
      }
    }
    if (!(await this.info())) {
      throw new ClamdUnavailableError(
        `ClamAV imzo bazasi yo'q (${this.o.dbDir}); freshclam: ${status}`,
      );
    }
  }
}
