import { JOBS, QUEUES } from '@zornavo/shared';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pino from 'pino';
import { PermanentJobError } from './errors';
import { JobRunner, type QueueProcessor } from './job-runner';
import { stableUuid } from './stable-uuid';

const counter = () => ({ inc: jest.fn() });

function makeRunner(processors: QueueProcessor[]) {
  const queues = { add: jest.fn().mockResolvedValue('x') };
  const metrics = {
    jobs: counter(),
    deadLetters: counter(),
    jobDuration: { startTimer: jest.fn(() => jest.fn()) },
  };
  let workDir = '';
  const config = { get: (k: string) => (k === 'WORK_DIR' ? workDir : undefined) };
  const runner = new JobRunner(
    processors,
    {} as never,
    pino({ level: 'silent' }),
    queues as never,
    metrics as never,
    config as never,
  );
  return { runner, queues, metrics, setWorkDir: (d: string) => (workDir = d) };
}

const job = (name: string, data: unknown, over: Record<string, unknown> = {}) => ({
  id: 'j1',
  name,
  queueName: QUEUES.maintenance,
  data,
  attemptsMade: 0,
  opts: { attempts: 3 },
  ...over,
});

describe('JobRunner', () => {
  let dir: string;
  beforeAll(async () => (dir = await mkdtemp(join(tmpdir(), 'runner-'))));
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("payload Zod bilan tekshiriladi — noto'g'ri payload qaytarib bo'lmaydigan xato", async () => {
    const handler = jest.fn();
    const { runner } = makeRunner([{ handlers: () => ({ [JOBS.retention]: handler }) }]);
    await expect(
      runner.process(job(JOBS.retention, { dryRun: 'yes' }) as never),
    ).rejects.toBeInstanceOf(PermanentJobError);
    expect(handler).not.toHaveBeenCalled();
    await expect(runner.process(job('no-such-job', {}) as never)).rejects.toThrow(/UNKNOWN_JOB/);
  });

  it("uzilib qolgan vazifaning eski papkasi o'chadi, yangisi va begona papka qoladi", async () => {
    const base = await mkdtemp(join(dir, 'sweep-'));
    const old = new Date(Date.now() - 25 * 3600_000);
    for (const n of ['zv-media-old', 'zv-media-new', 'clamd-tmp']) await mkdir(join(base, n));
    await writeFile(join(base, 'zv-media-old', 'a.wav'), 'x');
    await utimes(join(base, 'zv-media-old'), old, old);
    await utimes(join(base, 'clamd-tmp'), old, old);
    const { runner, setWorkDir } = makeRunner([]);
    setWorkDir(base);
    expect(await runner.sweepWorkDir()).toBe(1);
    expect(existsSync(join(base, 'zv-media-old'))).toBe(false);
    expect(existsSync(join(base, 'zv-media-new'))).toBe(true);
    expect(existsSync(join(base, 'clamd-tmp'))).toBe(true);
  });

  it('handler natijasi, metrika va vaqtinchalik papka tozalanishi', async () => {
    let created = '';
    const { runner, metrics, setWorkDir } = makeRunner([
      {
        handlers: () => ({
          [JOBS.retention]: async (d, ctx) => {
            created = await ctx.workDir();
            await writeFile(join(created, 'f'), 'x');
            return { dryRun: d.dryRun };
          },
        }),
      },
    ]);
    setWorkDir(dir);
    await expect(runner.process(job(JOBS.retention, { dryRun: true }) as never)).resolves.toEqual({
      dryRun: true,
    });
    expect(created.startsWith(dir)).toBe(true);
    expect(existsSync(created)).toBe(false);
    expect(metrics.jobs.inc).toHaveBeenCalledWith({
      queue: QUEUES.maintenance,
      job: JOBS.retention,
      status: 'completed',
    });
  });

  it('bir vazifaga ikki handler — xato', () => {
    const p = { handlers: () => ({ [JOBS.retention]: jest.fn() }) };
    expect(() => makeRunner([p, p])).toThrow(/ikki handler/);
  });

  it('dead-letter: oraliq xato — qayta urinish, oxirgi urinish yoki PermanentJobError — DLQ', async () => {
    const { runner, queues, metrics } = makeRunner([]);
    await runner.onFailed(
      job(JOBS.retention, {}, { attemptsMade: 1 }) as never,
      new Error('db down'),
    );
    expect(queues.add).not.toHaveBeenCalled();
    expect(metrics.jobs.inc).toHaveBeenCalledWith(expect.objectContaining({ status: 'retry' }));

    await runner.onFailed(
      job(JOBS.retention, { dryRun: true }, { attemptsMade: 3 }) as never,
      new Error('db down'),
    );
    expect(queues.add).toHaveBeenCalledWith(
      JOBS.deadLetter,
      expect.objectContaining({
        queue: QUEUES.maintenance,
        jobName: JOBS.retention,
        data: { dryRun: true },
        attemptsMade: 3,
        failedReason: 'db down',
      }),
      { jobId: `dlq-${QUEUES.maintenance}-j1-3` },
    );

    queues.add.mockClear();
    await runner.onFailed(
      job(JOBS.retention, {}, { attemptsMade: 1 }) as never,
      new PermanentJobError('BAD', 'x'),
    );
    expect(queues.add).toHaveBeenCalledTimes(1);
    expect(metrics.deadLetters.inc).toHaveBeenCalledTimes(2);
  });
});

describe('stableUuid', () => {
  it('deterministik, v8 formatida', () => {
    const a = stableUuid('notification:x');
    expect(a).toBe(stableUuid('notification:x'));
    expect(a).not.toBe(stableUuid('notification:y'));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
