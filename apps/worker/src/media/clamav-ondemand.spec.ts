import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateWorkerEnv } from '../config/worker-env';
import { clamdCommand, parseClamdVersion, type ScanResult } from './clamav';
import { parseCvdHeader, readClamavDbInfo } from './clamav-db';
import {
  ClamavUpdater,
  FRESHCLAM_MIN_INTERVAL_MS,
  FRESHCLAM_MISSING_RETRY_MS,
  renderFreshclamConf,
} from './clamav-updater';
import { assertOndemandReady } from './clamav.service';
import {
  ClamdSupervisor,
  ClamdUnavailableError,
  renderClamdConf,
  type ChildLike,
  type ClamdSupervisorOptions,
  type Launcher,
} from './clamd-supervisor';
import {
  CachingScanner,
  cleanKey,
  infectedKey,
  type CacheStore,
  type VersionedScanner,
} from './scan-cache';

const silent = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let root: string;
beforeEach(async () => {
  // unix socket yo'li ≤ 107 bayt — qisqa papka.
  root = await mkdtemp(join(tmpdir(), 'zc-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

// ------------------------------------------------------------------ soxta clamd (unix socket, haqiqiy protokol)

/** Haqiqiy clamd protokolini (PING/VERSION/RELOAD/INSTREAM) gapiradigan soxta jarayon. "VIRUS" so'zi bor oqim — FOUND. */
class FakeClamd extends EventEmitter implements ChildLike {
  static launched = 0;
  readonly pid = 4242;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  private server?: Server;
  private readonly sockets = new Set<Socket>();

  constructor(
    private readonly socketPath: string,
    private readonly o: {
      startDelayMs?: number;
      exitImmediately?: number;
      neverListen?: boolean;
      version?: number;
    },
  ) {
    super();
    FakeClamd.launched++;
    if (o.exitImmediately !== undefined) {
      setTimeout(() => this.finish(o.exitImmediately!, null), 10);
      return;
    }
    if (!o.neverListen) setTimeout(() => this.listen(), o.startDelayMs ?? 50);
  }

  private listen(): void {
    this.server = createServer((sock) => {
      this.sockets.add(sock);
      sock.on('close', () => this.sockets.delete(sock));
      let buf = Buffer.alloc(0);
      let streaming = false;
      let content = '';
      sock.on('data', (d: Buffer) => {
        buf = Buffer.concat([buf, d]);
        if (!streaming) {
          const nul = buf.indexOf(0);
          if (nul < 0) return;
          const cmd = buf.subarray(0, nul).toString();
          buf = buf.subarray(nul + 1);
          if (cmd === 'zPING') return void sock.end('PONG\0');
          if (cmd === 'zVERSION')
            return void sock.end(
              `ClamAV 1.4.6/${this.o.version ?? 27000}/Tue Dec 23 07:24:00 2026\0`,
            );
          if (cmd === 'zRELOAD') return void sock.end('RELOADING\0');
          if (cmd !== 'zINSTREAM') return void sock.end('UNKNOWN COMMAND\0');
          streaming = true;
        }
        while (buf.length >= 4) {
          const len = buf.readUInt32BE(0);
          if (len === 0) {
            sock.end(content.includes('VIRUS') ? 'stream: Test.Virus FOUND\0' : 'stream: OK\0');
            return;
          }
          if (buf.length < 4 + len) return;
          content += buf.subarray(4, 4 + len).toString('latin1');
          buf = buf.subarray(4 + len);
        }
      });
    });
    this.server.listen(this.socketPath);
  }

  private finish(code: number | null, signal: NodeJS.Signals | null): void {
    if (this.exitCode !== null || this.signalCode !== null) return;
    for (const s of this.sockets) s.destroy();
    this.server?.close();
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
  }

  /** Kutilmagan to'xtash (OOM, segfault). */
  crash(): void {
    this.finish(null, 'SIGSEGV');
  }

  kill(signal: NodeJS.Signals = 'SIGTERM'): boolean {
    setTimeout(() => this.finish(null, signal), 5);
    return true;
  }
}

function supervisor(
  over: Partial<ClamdSupervisorOptions> & {
    fake?: ConstructorParameters<typeof FakeClamd>[1];
  } = {},
) {
  const children: FakeClamd[] = [];
  const events: string[] = [];
  const runDir = join(root, 'r');
  const launcher: Launcher = (cmd, args) => {
    expect(args[0]).toBe('--foreground');
    const c = new FakeClamd(join(runDir, 'clamd.sock'), over.fake ?? {});
    children.push(c);
    return c;
  };
  const sup = new ClamdSupervisor({
    clamdPath: '/usr/sbin/clamd',
    dbDir: join(root, 'db'),
    runDir,
    tempDir: join(root, 't'),
    idleShutdownMs: 60_000,
    startTimeoutMs: 3000,
    maxThreads: 2,
    streamMaxMb: 2000,
    ensureDatabase: async () => undefined,
    log: silent,
    launcher,
    pingIntervalMs: 20,
    stopTimeoutMs: 500,
    hooks: {
      onReady: () => events.push('ready'),
      onCrash: () => events.push('crash'),
      onStartFailed: () => events.push('start_failed'),
      onIdleStop: () => events.push('idle_stop'),
    },
    ...over,
  });
  return { sup, children, events };
}

describe('ClamdSupervisor (lazy clamd)', () => {
  it('parallel skanlar bitta clamd ishga tushirishini kutadi (single-flight), keyin issiq clamd qayta ishlatiladi', async () => {
    const { sup, children, events } = supervisor({ fake: { startDelayMs: 150 } });
    expect(sup.state).toBe('stopped');
    const results = await Promise.all(
      Array.from({ length: 5 }, () => sup.use((addr) => clamdCommand(addr, 'PING', 1000))),
    );
    expect(results).toEqual(Array(5).fill('PONG'));
    expect(children).toHaveLength(1);
    expect(sup.state).toBe('ready');
    await sup.use((addr) => clamdCommand(addr, 'PING', 1000));
    expect(children).toHaveLength(1);
    expect(events).toEqual(['ready']);
    // clamd.conf: xotira sozlamalari
    const conf = await readFile(join(root, 'r', 'clamd.conf'), 'utf8');
    expect(conf).toContain('ConcurrentDatabaseReload no');
    expect(conf).toContain(`LocalSocket ${join(root, 'r', 'clamd.sock')}`);
    await sup.stop();
  });

  it("bo'sh turgach to'xtaydi (RAM bo'shaydi), skan davomida esa to'xtamaydi; keyingi skan qayta ishga tushiradi", async () => {
    const { sup, children, events } = supervisor({ idleShutdownMs: 120 });
    await sup.use(async (addr) => {
      await sleep(300); // idle muddatidan uzun skan — to'xtatilmasligi kerak
      expect(await clamdCommand(addr, 'PING', 1000)).toBe('PONG');
    });
    expect(sup.state).toBe('ready');
    await sleep(80);
    expect(sup.state).toBe('ready');
    await sleep(250);
    expect(sup.state).toBe('stopped');
    expect(children[0]!.signalCode).toBe('SIGTERM');
    expect(events).toContain('idle_stop');
    expect(existsSync(join(root, 'r', 'clamd.sock'))).toBe(false);

    await sup.use((addr) => clamdCommand(addr, 'PING', 1000));
    expect(children).toHaveLength(2);
    await sup.stop();
  });

  it('clamd ishga tushmasa — ClamdUnavailableError (vaqtinchalik, BullMQ qayta uriniladi), holat stopped', async () => {
    const { sup, events } = supervisor({ fake: { exitImmediately: 1 } });
    const fn = jest.fn();
    await expect(sup.use(fn)).rejects.toBeInstanceOf(ClamdUnavailableError);
    expect(fn).not.toHaveBeenCalled();
    expect(sup.state).toBe('stopped');
    expect(events).toEqual(['start_failed']);
  });

  it("PING javob bermasa — start timeout, jarayon o'ldiriladi", async () => {
    const { sup, children } = supervisor({ fake: { neverListen: true }, startTimeoutMs: 200 });
    await expect(sup.use(async () => 'x')).rejects.toThrow(/tayyor bo'lmadi/);
    await sleep(20);
    expect(children[0]!.signalCode).toBe('SIGTERM');
    expect(sup.state).toBe('stopped');
  });

  it("imzo bazasi yo'q (ensureDatabase xato) — clamd ishga tushirilmaydi, xato vaqtinchalik", async () => {
    const { sup, children } = supervisor({
      ensureDatabase: async () => Promise.reject(new ClamdUnavailableError("baza yo'q")),
    });
    await expect(sup.use(async () => 'x')).rejects.toBeInstanceOf(ClamdUnavailableError);
    expect(children).toHaveLength(0);
  });

  it("ishlab turgan clamd crash bo'lsa — joriy skan xato beradi, keyingisi clamd'ni qayta ishga tushiradi", async () => {
    const { sup, children, events } = supervisor();
    await sup.ensureReady();
    children[0]!.crash();
    await sleep(10);
    expect(sup.state).toBe('stopped');
    expect(events).toContain('crash');
    expect(await sup.use((addr) => clamdCommand(addr, 'PING', 1000))).toBe('PONG');
    expect(children).toHaveLength(2);
    await sup.stop();
  });

  it("yangi imzolar: bo'sh clamd darhol to'xtatiladi, skan ketayotgan bo'lsa — skan tugagach (RELOAD ishlatilmaydi)", async () => {
    const { sup, children } = supervisor({ fake: { version: 27123 } });
    expect(await sup.refreshDatabase()).toBe('not_running');
    expect(await sup.loadedVersion()).toBeNull();
    await sup.use(async () => undefined);
    expect(await sup.loadedVersion()).toBe(27123);
    expect(await sup.refreshDatabase()).toBe('restarting');
    expect(sup.state).toBe('stopped');

    let refresh: Promise<string> | undefined;
    await sup.use(async (addr) => {
      refresh = sup.refreshDatabase();
      expect(await refresh).toBe('deferred');
      expect(await clamdCommand(addr, 'PING', 1000)).toBe('PONG'); // joriy skan uzilmaydi
    });
    await sleep(50);
    expect(sup.state).toBe('stopped');
    await sup.use(async () => undefined);
    expect(children).toHaveLength(3);
    expect(children.map((c) => c.signalCode)).toEqual(['SIGTERM', 'SIGTERM', null]);
    await sup.stop();
  });

  it('clamd.conf va freshclam.conf', () => {
    const c = renderClamdConf({
      dbDir: '/var/lib/clamav',
      socketPath: '/tmp/z/clamd.sock',
      tempDir: '/work/clamd-tmp',
      maxThreads: 2,
      streamMaxMb: 2000,
    });
    expect(c).toMatch(/^StreamMaxLength 2000M$/m);
    expect(c).toMatch(/^MaxFileSize 2000M$/m);
    expect(c).toMatch(/^MaxThreads 2$/m);
    expect(c).toMatch(/^SelfCheck 0$/m);
    expect(c).not.toMatch(/^TCPSocket/m);
    const f = renderFreshclamConf({ dbDir: '/var/lib/clamav' });
    expect(f).toMatch(/^DatabaseMirror database\.clamav\.net$/m);
    expect(f).not.toMatch(/^Checks/m);
  });

  it("VERSION javobini o'qish", () => {
    expect(parseClamdVersion('ClamAV 1.4.6/27859/Tue Dec 23 07:24:00 2026')).toBe(27859);
    expect(parseClamdVersion('ClamAV 1.4.6')).toBeNull();
  });
});

// ------------------------------------------------------------------ natija keshi

function memStore(fail = false): CacheStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (k) => {
      if (fail) throw new Error('redis down');
      return data.get(k) ?? null;
    },
    set: async (k, v) => {
      if (fail) throw new Error('redis down');
      data.set(k, v);
    },
  };
}

function fakeScanner(
  result: ScanResult,
  version: number | null,
): VersionedScanner & { scans: number; version: number | null } {
  const s = {
    scans: 0,
    version,
    scanFile: async () => {
      s.scans++;
      return result;
    },
    currentDbVersion: async () => s.version,
  };
  return s;
}

describe('CachingScanner (sha256 + imzo bazasi versiyasi)', () => {
  const sha = 'a'.repeat(64);

  it('toza fayl: birinchi marta skan, keyin shu baza versiyasi bilan keshdan', async () => {
    const store = memStore();
    const inner = fakeScanner({ clean: true }, 100);
    const sources: string[] = [];
    const c = new CachingScanner(inner, store, silent, (_r, src) => sources.push(src));
    expect(await c.scanFile('/x', { sha256: sha })).toEqual({ clean: true });
    expect(store.data.get(cleanKey(sha, 100))).toBe('1');
    expect(await c.scanFile('/x', { sha256: sha })).toEqual({ clean: true, cached: true });
    expect(inner.scans).toBe(1);
    expect(sources).toEqual(['scan', 'cache']);
  });

  it("baza versiyasi o'zgarsa (yangi imzolar) — qayta skanerlanadi", async () => {
    const store = memStore();
    const inner = fakeScanner({ clean: true }, 100);
    const c = new CachingScanner(inner, store, silent);
    await c.scanFile('/x', { sha256: sha });
    inner.version = 101;
    expect(await c.scanFile('/x', { sha256: sha })).toEqual({ clean: true });
    expect(inner.scans).toBe(2);
    expect(store.data.has(cleanKey(sha, 101))).toBe(true);
  });

  it('zararli natija "zararli" sifatida keshlanadi (versiyadan qat\'i nazar darhol rad), hech qachon toza emas', async () => {
    const store = memStore();
    const inner = fakeScanner({ clean: false, signature: 'Eicar-Test-Signature' }, 100);
    const c = new CachingScanner(inner, store, silent);
    expect(await c.scanFile('/x', { sha256: sha })).toEqual({
      clean: false,
      signature: 'Eicar-Test-Signature',
    });
    expect(store.data.get(infectedKey(sha))).toBe('Eicar-Test-Signature');
    expect([...store.data.keys()].some((k) => k.startsWith('clamav:clean:'))).toBe(false);
    inner.version = 200;
    expect(await c.scanFile('/x', { sha256: sha })).toEqual({
      clean: false,
      signature: 'Eicar-Test-Signature',
      cached: true,
    });
    expect(inner.scans).toBe(1);
  });

  it("versiya noma'lum, Redis ishlamaydi yoki xesh yo'q — har doim haqiqiy skan (fail closed)", async () => {
    const inner = fakeScanner({ clean: true }, null);
    const store = memStore();
    const c = new CachingScanner(inner, store, silent);
    await c.scanFile('/x', { sha256: sha });
    await c.scanFile('/x', { sha256: sha });
    expect(inner.scans).toBe(2);
    expect(store.data.size).toBe(0);

    const inner2 = fakeScanner({ clean: true }, 5);
    const broken = new CachingScanner(inner2, memStore(true), silent);
    await expect(broken.scanFile('/x', { sha256: sha })).resolves.toEqual({ clean: true });
    await broken.scanFile('/x', { sha256: sha });
    expect(inner2.scans).toBe(2);

    const inner3 = fakeScanner({ clean: true }, 5);
    const c3 = new CachingScanner(inner3, memStore(), silent);
    await c3.scanFile('/x');
    await c3.scanFile('/x', { sha256: 'not-a-hash' });
    expect(inner3.scans).toBe(2);
  });

  it("skandan oldin clamd to'xtagan (versiya null) — skandan keyingi (yuklangan) versiya bilan yoziladi", async () => {
    const store = memStore();
    const inner = fakeScanner({ clean: true }, null);
    inner.scanFile = async () => {
      inner.scans++;
      inner.version = 300; // clamd skan uchun ishga tushdi
      return { clean: true };
    };
    await new CachingScanner(inner, store, silent).scanFile('/x', { sha256: sha });
    expect(store.data.get(cleanKey(sha, 300))).toBe('1');
  });
});

// ------------------------------------------------------------------ imzo bazasi va freshclam

const cvdHeader = (version: number, stime: number) =>
  Buffer.concat([
    Buffer.from(
      `ClamAV-VDB:23 Dec 2026 06-28 +0000:${version}:355843:90:md5:dsig:builder:${stime}`,
    ),
    Buffer.alloc(512),
  ]).subarray(0, 512);

async function writeDb(dir: string, version: number, stime = Math.floor(Date.now() / 1000)) {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'main.cvd'), cvdHeader(63, stime));
  await writeFile(join(dir, 'daily.cld'), cvdHeader(version, stime));
}

describe('ClamAV imzo bazasi (sarlavha) va ClamavUpdater (freshclam)', () => {
  it('CVD/CLD sarlavhasi: versiya va qurilgan vaqt; cld va cvd dan kattasi', async () => {
    expect(parseCvdHeader(cvdHeader(28220, 1798007288).toString('latin1'))).toEqual({
      version: 28220,
      builtAt: new Date(1798007288 * 1000),
    });
    expect(parseCvdHeader('garbage')).toBeNull();
    const dir = join(root, 'db');
    expect(await readClamavDbInfo(dir)).toBeNull();
    await writeDb(dir, 500, 1798000000);
    await writeFile(join(dir, 'daily.cvd'), cvdHeader(480, 1797000000));
    expect(await readClamavDbInfo(dir)).toEqual({
      version: 500,
      builtAt: new Date(1798000000 * 1000),
    });
    await rm(join(dir, 'main.cvd'));
    expect(await readClamavDbInfo(dir)).toBeNull(); // main yo'q — baza to'liq emas
  });

  function updater(
    runner: (args: string[]) => Promise<void>,
    over: Partial<ConstructorParameters<typeof ClamavUpdater>[0]> = {},
  ) {
    const calls: string[][] = [];
    const seen: { version: number; updated: boolean }[] = [];
    const u = new ClamavUpdater({
      freshclamPath: '/usr/bin/freshclam',
      dbDir: join(root, 'db'),
      runDir: join(root, 'r'),
      updateIntervalMs: 6 * 3600_000,
      log: silent,
      runner: async (_cmd, args) => {
        calls.push(args);
        await runner(args);
        return { output: '' };
      },
      onDatabase: (info, updated) => {
        seen.push({ version: info.version, updated });
      },
      lockPollMs: 10,
      lockWaitMs: 300,
      ...over,
    });
    return { u, calls, seen };
  }

  it('freshclam: baza yuklanadi, versiya xabar qilinadi; darhol qayta chaqirish — soatlik chegara (not_due)', async () => {
    let v = 1000;
    const { u, calls, seen } = updater(async () => writeDb(join(root, 'db'), v));
    await mkdir(join(root, 'db'), { recursive: true });
    expect(await u.tick()).toBe('updated');
    expect(calls[0]).toEqual(expect.arrayContaining([`--datadir=${join(root, 'db')}`, '--stdout']));
    expect(seen).toEqual([{ version: 1000, updated: true }]);
    expect(await readFile(join(root, 'r', 'freshclam.conf'), 'utf8')).toContain(
      `DatabaseDirectory ${join(root, 'db')}`,
    );
    v = 1001;
    expect(await u.tick()).toBe('not_due');
    expect(await u.update()).toBe('not_due'); // qo'lda chaqirish ham chegarani buzmaydi
    expect(calls).toHaveLength(1);
    // CLAMAV_UPDATE_HOURS o'tdi
    const past = new Date(Date.now() - 6 * 3600_000 - 1000);
    await utimes(join(root, 'db', '.zornavo-freshclam-attempt'), past, past);
    expect(await u.tick()).toBe('updated');
    expect(seen[1]).toEqual({ version: 1001, updated: true });
  });

  it("oraliq kamida 1 soat (ClamAV CDN talabi); baza yo'q bo'lsa muvaffaqiyatsiz urinishdan 10 daqiqa keyin", async () => {
    const { u } = updater(async () => Promise.reject(new Error('network')), {
      updateIntervalMs: 60_000,
    });
    expect(u.intervalMs).toBe(FRESHCLAM_MIN_INTERVAL_MS);
    await mkdir(join(root, 'db'), { recursive: true });
    expect(await u.tick()).toBe('failed');
    expect(await u.isDue()).toBe(false);
    expect(await u.isDue(Date.now() + FRESHCLAM_MISSING_RETRY_MS + 1000)).toBe(true);
    await writeDb(join(root, 'db'), 7);
    expect(await u.isDue(Date.now() + FRESHCLAM_MISSING_RETRY_MS + 1000)).toBe(false); // baza bor — 1 soat
    expect(await u.isDue(Date.now() + FRESHCLAM_MIN_INTERVAL_MS + 1000)).toBe(true);
  });

  it("boshqa replika lock'ni ushlab tursa — locked; eski (tashlab ketilgan) lock o'chiriladi", async () => {
    const { u, calls } = updater(async () => writeDb(join(root, 'db'), 9));
    await mkdir(join(root, 'db'), { recursive: true });
    const lock = join(root, 'db', '.zornavo-freshclam.lock');
    await writeFile(lock, 'other');
    expect(await u.update()).toBe('locked');
    expect(calls).toHaveLength(0);
    const old = new Date(Date.now() - 3600_000);
    await utimes(lock, old, old);
    expect(await u.update()).toBe('updated');
    expect(existsSync(lock)).toBe(false);
  });

  it("ensureDatabase: baza yo'q — freshclam kutiladi; muvaffaqiyatsiz bo'lsa ClamdUnavailableError", async () => {
    const ok = updater(async () => writeDb(join(root, 'db'), 11));
    await mkdir(join(root, 'db'), { recursive: true });
    await expect(ok.u.ensureDatabase()).resolves.toBeUndefined();
    expect(ok.calls).toHaveLength(1);
    await ok.u.ensureDatabase(); // baza bor — freshclam chaqirilmaydi
    expect(ok.calls).toHaveLength(1);

    await rm(join(root, 'db'), { recursive: true, force: true });
    await mkdir(join(root, 'db'), { recursive: true });
    const bad = updater(async () => Promise.reject(new Error('403')));
    await expect(bad.u.ensureDatabase()).rejects.toBeInstanceOf(ClamdUnavailableError);
  });

  it('parallel ensureDatabase — bitta freshclam (single-flight)', async () => {
    const { u, calls } = updater(async () => {
      await sleep(50);
      await writeDb(join(root, 'db'), 12);
    });
    await mkdir(join(root, 'db'), { recursive: true });
    await Promise.all([u.ensureDatabase(), u.ensureDatabase(), u.ensureDatabase()]);
    expect(calls).toHaveLength(1);
  });
});

// ------------------------------------------------------------------ muhit tekshiruvi

describe('CLAMAV_MODE muhit tekshiruvi', () => {
  const prod = (extra: Record<string, string>) => ({
    NODE_ENV: 'production',
    APP_ENV: 'production',
    DATABASE_URL: 'postgresql://u:p@db:5432/zornavo',
    REDIS_URL: 'redis://redis:6379',
    API_PUBLIC_URL: 'https://api.example.uz',
    WEB_PUBLIC_URL: 'https://example.uz',
    STUDIO_ARTIST_URL: 'https://artist.example.uz',
    STUDIO_LABEL_URL: 'https://leybl.example.uz',
    S3_ENDPOINT: 'https://s3.example.uz',
    CDN_PUBLIC_URL: 'https://cdn.example.uz',
    FIELD_ENCRYPTION_KEYS: `1:${randomBytes(32).toString('base64')}`,
    FIELD_ENCRYPTION_ACTIVE_VERSION: '1',
    MAIL_TRANSPORT: 'queue',
    SMS_PROVIDERS: 'eskiz',
    METRICS_TOKEN: randomBytes(24).toString('hex'),
    ...extra,
  });

  it('daemon (standart): productionda CLAMAV_HOST majburiy', () => {
    expect(() => validateWorkerEnv(prod({}))).toThrow(/CLAMAV_HOST/);
    expect(validateWorkerEnv(prod({ CLAMAV_HOST: 'clamav' })).CLAMAV_MODE).toBe('daemon');
  });

  it('ondemand: CLAMAV_HOST shart emas; standart qiymatlar', () => {
    const env = validateWorkerEnv(prod({ CLAMAV_MODE: 'ondemand' }));
    expect(env).toMatchObject({
      CLAMAV_MODE: 'ondemand',
      CLAMAV_IDLE_SHUTDOWN_SEC: 300,
      CLAMAV_UPDATE_HOURS: 6,
      CLAMAV_DB_DIR: '/var/lib/clamav',
    });
  });

  it("noto'g'ri qiymatlar rad etiladi (rejim, soatiga bir martadan tez yangilash)", () => {
    expect(() => validateWorkerEnv(prod({ CLAMAV_MODE: 'off' }))).toThrow(/CLAMAV_MODE/);
    expect(() =>
      validateWorkerEnv(prod({ CLAMAV_MODE: 'ondemand', CLAMAV_UPDATE_HOURS: '0' })),
    ).toThrow(/CLAMAV_UPDATE_HOURS/);
    expect(() =>
      validateWorkerEnv(prod({ CLAMAV_MODE: 'ondemand', CLAMAV_IDLE_SHUTDOWN_SEC: '5' })),
    ).toThrow(/CLAMAV_IDLE_SHUTDOWN_SEC/);
    expect(
      validateWorkerEnv({ ...prod({ CLAMAV_HOST: 'clamav' }), CLAMAV_MODE: '' }).CLAMAV_MODE,
    ).toBe('daemon');
  });

  it("ondemand ishga tushish tekshiruvi: dastur yo'q yoki DB papkasi yozilmaydi — aniq xato", async () => {
    const exe = join(root, 'clamd');
    await writeFile(exe, '#!/bin/sh\n', { mode: 0o755 });
    await expect(
      assertOndemandReady({ clamdPath: exe, freshclamPath: exe, dbDir: join(root, 'db') }),
    ).resolves.toBeUndefined();
    expect((await stat(join(root, 'db'))).isDirectory()).toBe(true);
    await expect(
      assertOndemandReady({
        clamdPath: join(root, 'nope'),
        freshclamPath: 'definitely-not-freshclam-xyz',
        dbDir: join(root, 'db'),
      }),
    ).rejects.toThrow(/CLAMD_PATH[\s\S]*FRESHCLAM_PATH/);
    await writeFile(join(root, 'file'), 'x');
    await expect(
      assertOndemandReady({ clamdPath: exe, freshclamPath: exe, dbDir: join(root, 'file', 'sub') }),
    ).rejects.toThrow(/CLAMAV_DB_DIR/);
  });
});
