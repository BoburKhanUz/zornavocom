/**
 * Haqiqiy clamd/freshclam bilan (CLAMAV_MODE=ondemand): lazy start, EICAR aniqlanadi, toza fayl o'tadi, bo'sh turgach
 * clamd to'xtaydi (xotira bo'shaydi). Vositalar bo'lmasa o'tkazib yuboriladi.
 *
 *   CLAMAV_IT_DB_DIR=<yoziladigan papka> CLAMD_PATH=/usr/sbin/clamd FRESHCLAM_PATH=/usr/bin/freshclam \
 *     pnpm --filter @zornavo/worker exec jest --selectProjects integration test/clamav-ondemand.int-spec.ts
 *
 * Worker image ichida ishlatish (clamav-daemon paketi bilan) — docs/CLAMAV.md "Tekshirish".
 * Papkada baza bo'lmasa freshclam uni yuklaydi (database.clamav.net, ~110 MB).
 */
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ClamdScanner } from '../src/media/clamav';
import { ClamavUpdater } from '../src/media/clamav-updater';
import { ClamdSupervisor } from '../src/media/clamd-supervisor';

const dbDir = process.env.CLAMAV_IT_DB_DIR;
const clamd = process.env.CLAMD_PATH ?? '/usr/sbin/clamd';
const freshclam = process.env.FRESHCLAM_PATH ?? '/usr/bin/freshclam';
const enabled = Boolean(dbDir) && existsSync(clamd) && existsSync(freshclam);
const d = enabled ? describe : describe.skip;
if (!enabled)
  console.warn(
    "clamav-ondemand.int-spec: CLAMAV_IT_DB_DIR/clamd/freshclam yo'q — o'tkazib yuborildi",
  );

const log = {
  info: () => undefined,
  warn: () => undefined,
  error: (o: object, m: string) => console.error(m, o),
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** EICAR test qatori — repoda butun holda saqlanmaydi (gitleaks/AV), bo'laklardan yig'iladi. */
const eicar = () =>
  ['X5O!P%@AP[4\\PZX54(P^)7CC)7}', '$EICAR-STANDARD-', 'ANTIVIRUS-TEST-', 'FILE!$H+H*'].join('');

async function clamdPids(): Promise<number[]> {
  const out: number[] = [];
  for (const p of await readdir('/proc')) {
    if (!/^\d+$/.test(p)) continue;
    const comm = await readFile(`/proc/${p}/comm`, 'utf8').catch(() => '');
    if (comm.trim() === 'clamd') out.push(Number(p));
  }
  return out;
}
/** Konteyner (cgroup v2) xotirasi, MB — bo'lmasa null. */
const cgroupMb = async () => {
  const v = await readFile('/sys/fs/cgroup/memory.current', 'utf8').catch(() => '');
  return v ? Math.round(Number(v) / 1048576) : null;
};
const rssMb = async (pid: number) =>
  Number(/VmRSS:\s+(\d+)/.exec(await readFile(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0) / 1024;

d('ClamAV ondemand (haqiqiy clamd)', () => {
  let work: string;
  beforeAll(async () => {
    work = await mkdtemp(join(tmpdir(), 'zci-'));
  });
  afterAll(async () => {
    await rm(work, { recursive: true, force: true });
  });

  it("freshclam → lazy clamd → EICAR topiladi, toza fayl o'tadi → bo'sh turgach to'xtaydi", async () => {
    const updater = new ClamavUpdater({
      freshclamPath: freshclam,
      dbDir: dbDir!,
      runDir: join(work, 'run'),
      updateIntervalMs: 6 * 3600_000,
      log,
    });
    const t0 = Date.now();
    await updater.ensureDatabase();
    const info = await updater.info();
    expect(info?.version).toBeGreaterThan(0);
    console.warn(
      `[clamav-it] baza: daily=${info!.version}, ensureDatabase ${((Date.now() - t0) / 1000).toFixed(1)} s`,
    );

    let readySec = 0;
    const sup = new ClamdSupervisor({
      clamdPath: clamd,
      dbDir: dbDir!,
      runDir: join(work, 'run'),
      tempDir: join(work, 'tmp'),
      idleShutdownMs: 4000,
      startTimeoutMs: 300_000,
      maxThreads: 2,
      streamMaxMb: 2000,
      ensureDatabase: () => updater.ensureDatabase(),
      log,
      hooks: { onReady: (s) => (readySec = s) },
    });
    const bad = join(work, 'eicar.txt');
    const good = join(work, 'clean.bin');
    await writeFile(bad, eicar());
    await writeFile(good, Buffer.alloc(256 * 1024, 7));

    expect(await clamdPids()).toEqual([]);
    const scan = (p: string) => sup.use((addr) => new ClamdScanner(addr, 60_000).scanFile(p));
    const [r1, r2] = await Promise.all([scan(bad), scan(good)]); // parallel — bitta start
    expect(r1).toEqual({ clean: false, signature: expect.stringMatching(/Eicar/i) });
    expect(r2).toEqual({ clean: true });
    const pids = await clamdPids();
    expect(pids).toHaveLength(1);
    const rss = await rssMb(pids[0]!);
    const cgPeak = await cgroupMb();
    const t1 = Date.now();
    expect(await scan(good)).toEqual({ clean: true });
    const warmMs = Date.now() - t1;
    expect(await sup.loadedVersion()).toBe(info!.version);
    console.warn(
      `[clamav-it] cold start ${readySec.toFixed(1)} s, clamd RSS ${rss.toFixed(0)} MB, issiq skan ${warmMs} ms`,
    );

    // Yangi imzolar (freshclam) — bo'sh clamd to'xtatiladi, keyingi skan yangi bazani yuklaydi.
    expect(await sup.refreshDatabase()).toBe('restarting');
    expect(await clamdPids()).toEqual([]);
    expect(await scan(bad)).toMatchObject({ clean: false });
    console.warn(`[clamav-it] baza yangilangach qayta ishga tushish ${readySec.toFixed(1)} s`);

    await sleep(6000);
    expect(sup.state).toBe('stopped');
    expect(await clamdPids()).toEqual([]);
    console.warn(
      `[clamav-it] bo'sh turgach clamd to'xtadi; konteyner xotirasi ${cgPeak ?? '?'} MB → ${(await cgroupMb()) ?? '?'} MB`,
    );
  });
});
