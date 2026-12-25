import { spawn } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { clamdCommand, parseClamdVersion, type ClamdAddress } from './clamav';

/**
 * clamd ishga tusha olmadi / to'xtab qoldi / imzo bazasi yo'q. Oddiy `Error` — BullMQ vazifani backoff bilan
 * qayta uriniladi (fail closed: fayl hech qachon "tekshirilmagan holda" o'tkazilmaydi).
 */
export class ClamdUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClamdUnavailableError';
  }
}

export type ClamdState = 'stopped' | 'starting' | 'ready' | 'stopping';

/** `child_process.ChildProcess` ning supervisor ishlatadigan qismi (testlarda — soxta jarayon). */
export interface ChildLike {
  readonly pid?: number;
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
  readonly stdout?: NodeJS.ReadableStream | null;
  readonly stderr?: NodeJS.ReadableStream | null;
  kill(signal?: NodeJS.Signals): boolean;
  once(event: 'exit', cb: (code: number | null, signal: NodeJS.Signals | null) => void): this;
  once(event: 'error', cb: (err: Error) => void): this;
}
export type Launcher = (cmd: string, args: string[]) => ChildLike;

export interface SupervisorLog {
  debug?(obj: object, msg: string): void;
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

export interface SupervisorHooks {
  onState?(state: ClamdState): void;
  /** clamd tayyor bo'ldi (soniya: ishga tushirishdan PING javobigacha, baza yuklash bilan). */
  onReady?(startSeconds: number): void;
  /** clamd kutilmaganda to'xtadi (crash, OOM). */
  onCrash?(): void;
  onStartFailed?(): void;
  /** Bo'sh turgani uchun to'xtatildi. */
  onIdleStop?(): void;
}

export interface ClamdSupervisorOptions {
  clamdPath: string;
  dbDir: string;
  /** Socket va clamd.conf uchun papka (read-only root FS: /tmp ostida). */
  runDir: string;
  /** clamd INSTREAM ma'lumotini vaqtincha shu yerga yozadi (katta fayllar — /tmp tmpfs emas, WORK_DIR). */
  tempDir: string;
  idleShutdownMs: number;
  startTimeoutMs: number;
  maxThreads: number;
  /** Bitta oqim (fayl) uchun maksimal hajm, MB. */
  streamMaxMb: number;
  /** clamd ishga tushishidan oldin: imzo bazasi bor-yo'qligini ta'minlaydi (yo'q bo'lsa freshclam'ni kutadi). */
  ensureDatabase: () => Promise<void>;
  log: SupervisorLog;
  hooks?: SupervisorHooks;
  launcher?: Launcher;
  pingIntervalMs?: number;
  stopTimeoutMs?: number;
}

/**
 * clamd.conf (ondemand). Xotira uchun: `ConcurrentDatabaseReload no` — reload paytida ikkinchi nusxa yuklanmaydi
 * (aks holda ~2× RAM). Bu rejimda clamd RELOAD paytida yangi ulanishlarni bloklaydi (o'lchangan: skan reload tugashini
 * kutib timeout'ga tushadi), shuning uchun RELOAD/SelfCheck ishlatilmaydi: yangi imzolar kelganda supervisor clamd'ni
 * bo'sh paytda to'xtatadi va keyingi skan yangi bazani yuklaydi (`refreshDatabase`). Hajm chegaralari yuklash siyosatiga
 * mos (apps/api/src/media/upload-policy.ts: audio ≤ 1 GB, rasm ≤ 30 MB); ClamAV 2 GB dan katta faylni texnik jihatdan
 * skanerlay olmaydi — shuning uchun 2000M (undan katta oqim clamd tomonidan rad etiladi → vazifa qayta uriniladi,
 * fail closed).
 */
export function renderClamdConf(o: {
  dbDir: string;
  socketPath: string;
  tempDir: string;
  maxThreads: number;
  streamMaxMb: number;
}): string {
  const size = `${o.streamMaxMb}M`;
  return [
    "# Zornavo worker (CLAMAV_MODE=ondemand) — ish vaqtida yoziladi, qo'lda tahrirlamang.",
    `LocalSocket ${o.socketPath}`,
    'LocalSocketMode 600',
    'FixStaleSocket yes',
    `DatabaseDirectory ${o.dbDir}`,
    `TemporaryDirectory ${o.tempDir}`,
    'Foreground yes',
    'LogTime no',
    'LogClean no',
    'LogVerbose no',
    `MaxThreads ${o.maxThreads}`,
    'MaxQueue 32',
    'ReadTimeout 180',
    'CommandReadTimeout 30',
    'IdleTimeout 60',
    'SelfCheck 0',
    'ConcurrentDatabaseReload no',
    `StreamMaxLength ${size}`,
    `MaxFileSize ${size}`,
    `MaxScanSize ${size}`,
    'ExitOnOOM yes',
    '',
  ].join('\n');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const defaultLauncher: Launcher = (cmd, args) =>
  spawn(cmd, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8' },
  });

/**
 * Lazy clamd (CLAMAV_MODE=ondemand): skan kerak bo'lganda worker konteyneri ichida clamd ishga tushiriladi (unix socket),
 * PING javob bergach skan qilinadi; keyingi skanlar issiq clamd'dan foydalanadi (bir reliz treklari ketma-ket keladi),
 * oxirgi skandan `idleShutdownMs` o'tgach to'xtatiladi — RAM (~1 GB imzo bazasi) bo'shaydi.
 *
 * - Bitta ishga tushirish (single-flight): parallel vazifalar bitta `starting` va'dasini kutadi.
 * - clamd ishga tushmasa / crash bo'lsa — `ClamdUnavailableError` (vaqtinchalik, BullMQ qayta urinadi). Hech qachon "skip".
 */
export class ClamdSupervisor {
  private stateValue: ClamdState = 'stopped';
  private child?: ChildLike;
  private starting?: Promise<void>;
  private stopping?: Promise<void>;
  private active = 0;
  private lastUsed = 0;
  private idleTimer?: NodeJS.Timeout;
  private restartWhenIdle = false;
  private readonly launcher: Launcher;

  constructor(private readonly o: ClamdSupervisorOptions) {
    this.launcher = o.launcher ?? defaultLauncher;
  }

  get state(): ClamdState {
    return this.stateValue;
  }

  get address(): { socketPath: string } {
    return { socketPath: join(this.o.runDir, 'clamd.sock') };
  }

  get activeScans(): number {
    return this.active;
  }

  private setState(s: ClamdState): void {
    if (this.stateValue === s) return;
    this.stateValue = s;
    this.o.hooks?.onState?.(s);
  }

  /** clamd tayyor bo'lishini kutib `fn` ni bajaradi; ish davomida clamd to'xtatilmaydi. */
  async use<T>(fn: (addr: ClamdAddress) => Promise<T>): Promise<T> {
    this.active++;
    this.clearIdle();
    try {
      await this.ensureReady();
      return await fn(this.address);
    } finally {
      this.active--;
      this.lastUsed = Date.now();
      if (this.active === 0) {
        if (this.restartWhenIdle) {
          this.restartWhenIdle = false;
          void this.refreshDatabase();
        } else this.scheduleIdle(this.o.idleShutdownMs);
      }
    }
  }

  ensureReady(): Promise<void> {
    if (this.stateValue === 'ready' && this.child) return Promise.resolve();
    if (!this.starting) {
      this.starting = this.start().finally(() => {
        this.starting = undefined;
      });
    }
    return this.starting;
  }

  private async start(): Promise<void> {
    if (this.stopping) await this.stopping;
    this.setState('starting');
    this.restartWhenIdle = false;
    const t0 = Date.now();
    try {
      await this.o.ensureDatabase();
      const socketPath = this.address.socketPath;
      const conf = join(this.o.runDir, 'clamd.conf');
      await mkdir(this.o.runDir, { recursive: true, mode: 0o700 });
      await mkdir(this.o.tempDir, { recursive: true, mode: 0o700 });
      await rm(socketPath, { force: true });
      await writeFile(
        conf,
        renderClamdConf({
          dbDir: this.o.dbDir,
          socketPath,
          tempDir: this.o.tempDir,
          maxThreads: this.o.maxThreads,
          streamMaxMb: this.o.streamMaxMb,
        }),
        { mode: 0o600 },
      );

      let exit: { code: number | null; signal: NodeJS.Signals | null; error?: string } | null =
        null;
      const child = this.launcher(this.o.clamdPath, ['--foreground', `--config-file=${conf}`]);
      this.child = child;
      child.once('error', (err) => {
        exit = { code: null, signal: null, error: err.message };
        this.onExit(child, null, null);
      });
      child.once('exit', (code, signal) => {
        exit ??= { code, signal };
        this.onExit(child, code, signal);
      });
      this.pipeLogs(child);

      const deadline = t0 + this.o.startTimeoutMs;
      for (;;) {
        if (exit) {
          const e = exit as { code: number | null; signal: NodeJS.Signals | null; error?: string };
          throw new ClamdUnavailableError(
            `clamd ishga tushmadi: ${e.error ?? `exit=${e.code ?? '-'} signal=${e.signal ?? '-'}`}`,
          );
        }
        const pong = await clamdCommand({ socketPath }, 'PING', 2000).catch(() => '');
        if (pong === 'PONG' && !exit) break;
        if (Date.now() > deadline)
          throw new ClamdUnavailableError(
            `clamd ${Math.round(this.o.startTimeoutMs / 1000)} s ichida tayyor bo'lmadi`,
          );
        await sleep(this.o.pingIntervalMs ?? 250);
      }
      const seconds = (Date.now() - t0) / 1000;
      this.setState('ready');
      this.o.hooks?.onReady?.(seconds);
      this.o.log.info(
        { seconds: Number(seconds.toFixed(2)), pid: child.pid },
        'clamd tayyor (ondemand)',
      );
    } catch (err) {
      await this.killChild();
      this.setState('stopped');
      this.o.hooks?.onStartFailed?.();
      const e =
        err instanceof ClamdUnavailableError
          ? err
          : new ClamdUnavailableError(`clamd: ${(err as Error).message}`);
      this.o.log.error({ err: e.message }, 'clamd ishga tushmadi');
      throw e;
    }
  }

  private pipeLogs(child: ChildLike): void {
    const forward = (stream: NodeJS.ReadableStream | null | undefined) => {
      if (!stream) return;
      let buf = '';
      stream.on('data', (d: Buffer | string) => {
        buf += d.toString();
        let i: number;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          // clamd ishga tushishda ~40 qator sozlama chiqaradi — debug; xato/ogohlantirishlar — warn.
          if (/ERROR|WARNING|LibClamAV Error/i.test(line))
            this.o.log.warn({ clamd: line.slice(0, 500) }, 'clamd');
          else this.o.log.debug?.({ clamd: line.slice(0, 500) }, 'clamd');
        }
        if (buf.length > 4096) buf = '';
      });
    };
    forward(child.stdout);
    forward(child.stderr);
  }

  private onExit(child: ChildLike, code: number | null, signal: NodeJS.Signals | null): void {
    if (this.child !== child) return;
    this.child = undefined;
    const prev = this.stateValue;
    if (prev === 'ready') {
      this.o.log.error({ code, signal }, "clamd kutilmaganda to'xtadi");
      this.o.hooks?.onCrash?.();
    }
    if (prev !== 'starting') this.setState('stopped');
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
  }

  private scheduleIdle(ms: number): void {
    this.clearIdle();
    this.idleTimer = setTimeout(() => void this.idleCheck(), Math.max(ms, 1));
    this.idleTimer.unref?.();
  }

  private async idleCheck(): Promise<void> {
    this.idleTimer = undefined;
    if (this.active > 0 || this.stateValue !== 'ready') return;
    const left = this.lastUsed + this.o.idleShutdownMs - Date.now();
    if (left > 0) return this.scheduleIdle(left);
    this.o.log.info(
      { idleSec: Math.round(this.o.idleShutdownMs / 1000) },
      "clamd bo'sh — to'xtatiladi (xotira bo'shatiladi)",
    );
    this.o.hooks?.onIdleStop?.();
    await this.stop();
  }

  /** clamd'ni to'xtatish (SIGTERM, keyin SIGKILL). Idempotent. */
  async stop(): Promise<void> {
    this.clearIdle();
    if (this.stopping) return this.stopping;
    if (!this.child) {
      this.setState('stopped');
      return;
    }
    this.setState('stopping');
    this.stopping = this.killChild().finally(() => {
      this.stopping = undefined;
      this.setState('stopped');
    });
    return this.stopping;
  }

  private async killChild(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.child = undefined;
    if (child.exitCode !== null || child.signalCode !== null) return;
    await new Promise<void>((resolve) => {
      let fallback: NodeJS.Timeout | undefined;
      const killer = setTimeout(() => {
        child.kill('SIGKILL');
        // `exit` hodisasi kelmasa ham (jarayon allaqachon tugagan) — osilib qolmaslik uchun.
        fallback = setTimeout(resolve, 2000);
      }, this.o.stopTimeoutMs ?? 10_000);
      killer.unref?.();
      child.once('exit', () => {
        clearTimeout(killer);
        if (fallback) clearTimeout(fallback);
        resolve();
      });
      child.kill('SIGTERM');
    });
  }

  /**
   * Diskda yangi imzolar: ishlayotgan clamd eski bazada. Skan bo'lmasa — darhol to'xtatiladi (keyingi skan yangi bazani
   * yuklaydi); skan ketayotgan bo'lsa — oxirgi skan tugashi bilan. clamd to'xtagan bo'lsa hech narsa qilinmaydi.
   */
  async refreshDatabase(): Promise<'restarting' | 'deferred' | 'not_running'> {
    if (this.stateValue !== 'ready' && this.stateValue !== 'starting') return 'not_running';
    if (this.active > 0 || this.stateValue === 'starting') {
      this.restartWhenIdle = true;
      return 'deferred';
    }
    this.o.log.info(
      {},
      "yangi ClamAV imzolari — clamd to'xtatiladi, keyingi skan yangi bazani yuklaydi",
    );
    await this.stop();
    return 'restarting';
  }

  /** Ishlayotgan clamd yuklagan imzo bazasi versiyasi; to'xtagan bo'lsa null. */
  async loadedVersion(): Promise<number | null> {
    if (this.stateValue !== 'ready') return null;
    return parseClamdVersion(await clamdCommand(this.address, 'VERSION', 5000).catch(() => ''));
  }
}
