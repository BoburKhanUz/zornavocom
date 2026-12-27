import {
  applyLowPriority,
  buildLowPriorityArgv,
  configureLowPriority,
  findExecutable,
  resetLowPriority,
  type LowPriorityConfig,
} from './process-priority';
import { workerEnvSchema } from '../config/worker-env';

const cfg = (o: Partial<LowPriorityConfig> = {}): LowPriorityConfig => ({
  commands: ['ffmpeg', 'ffprobe'],
  nice: 10,
  ioniceIdle: true,
  nicePath: '/usr/bin/nice',
  ionicePath: '/usr/bin/ionice',
  ...o,
});

describe('ffmpeg past ustuvorligi (nice/ionice)', () => {
  afterEach(() => resetLowPriority());

  it('ionice -c3 -t + nice -n 10 + asl argv', () => {
    expect(buildLowPriorityArgv('ffmpeg', ['-i', 'a.wav', 'out.m4a'], cfg())).toEqual({
      cmd: '/usr/bin/ionice',
      args: ['-c3', '-t', '/usr/bin/nice', '-n', '10', 'ffmpeg', '-i', 'a.wav', 'out.m4a'],
    });
  });
  it("faqat nice (ionice yo'q yoki o'chiq)", () => {
    const want = { cmd: '/usr/bin/nice', args: ['-n', '5', 'ffprobe', '-v', 'error'] };
    expect(
      buildLowPriorityArgv('ffprobe', ['-v', 'error'], cfg({ nice: 5, ionicePath: null })),
    ).toEqual(want);
    expect(
      buildLowPriorityArgv('ffprobe', ['-v', 'error'], cfg({ nice: 5, ioniceIdle: false })),
    ).toEqual(want);
  });
  it('faqat ionice (nice=0 yoki nice topilmagan)', () => {
    const want = { cmd: '/usr/bin/ionice', args: ['-c3', '-t', 'ffmpeg', '-y'] };
    expect(buildLowPriorityArgv('ffmpeg', ['-y'], cfg({ nice: 0 }))).toEqual(want);
    expect(buildLowPriorityArgv('ffmpeg', ['-y'], cfg({ nicePath: null }))).toEqual(want);
  });
  it("ikkalasi o'chiq/yo'q, sozlanmagan yoki boshqa dastur — o'zgarmaydi", () => {
    expect(buildLowPriorityArgv('ffmpeg', ['-y'], cfg({ nice: 0, ioniceIdle: false }))).toEqual({
      cmd: 'ffmpeg',
      args: ['-y'],
    });
    expect(
      buildLowPriorityArgv('ffmpeg', ['-y'], cfg({ nicePath: null, ionicePath: null })),
    ).toEqual({ cmd: 'ffmpeg', args: ['-y'] });
    expect(buildLowPriorityArgv('ffmpeg', ['-y'], null)).toEqual({ cmd: 'ffmpeg', args: ['-y'] });
    expect(buildLowPriorityArgv('fpcalc', ['-raw'], cfg())).toEqual({
      cmd: 'fpcalc',
      args: ['-raw'],
    });
  });
  it("configureLowPriority: dasturlar bir marta qidiriladi, topilmasa — jimgina o'tkaziladi", () => {
    const find = jest.fn((n: string) => (n === 'nice' ? '/bin/nice' : null));
    const p = configureLowPriority(
      { commands: ['/opt/ffmpeg', ''], nice: 10, ioniceIdle: true },
      find,
    );
    expect(p).toEqual({
      commands: ['/opt/ffmpeg'],
      nice: 10,
      ioniceIdle: true,
      nicePath: '/bin/nice',
      ionicePath: null,
    });
    expect(find).toHaveBeenCalledTimes(2);
    expect(applyLowPriority('/opt/ffmpeg', ['-y'])).toEqual({
      cmd: '/bin/nice',
      args: ['-n', '10', '/opt/ffmpeg', '-y'],
    });
    // O'chiq bo'lsa qidirilmaydi ham.
    const find2 = jest.fn(() => '/x');
    configureLowPriority({ commands: ['ffmpeg'], nice: 0, ioniceIdle: false }, find2);
    expect(find2).not.toHaveBeenCalled();
    expect(applyLowPriority('ffmpeg', ['-y'])).toEqual({ cmd: 'ffmpeg', args: ['-y'] });
  });
  it("findExecutable: PATH bo'yicha", () => {
    expect(findExecutable('sh', '/nonexistent:/bin:/usr/bin')).toMatch(/\/sh$/);
    expect(findExecutable('definitely-not-a-binary-zz', '/bin')).toBeNull();
  });
});

describe('FFMPEG_NICE / FFMPEG_IONICE_IDLE env', () => {
  const parse = (extra: Record<string, string>) => {
    const r = workerEnvSchema.safeParse(extra);
    return r.success ? r.data : null;
  };
  it("standart: nice 10, ionice yoqiq; bo'sh/0 — o'chiq; chegaradan tashqari — xato", () => {
    expect(parse({})).toMatchObject({ FFMPEG_NICE: 10, FFMPEG_IONICE_IDLE: true });
    expect(parse({ FFMPEG_NICE: '' })?.FFMPEG_NICE).toBe(0);
    expect(parse({ FFMPEG_NICE: '0' })?.FFMPEG_NICE).toBe(0);
    expect(parse({ FFMPEG_NICE: '15', FFMPEG_IONICE_IDLE: 'false' })).toMatchObject({
      FFMPEG_NICE: 15,
      FFMPEG_IONICE_IDLE: false,
    });
    expect(parse({ FFMPEG_NICE: '25' })).toBeNull();
    expect(parse({ FFMPEG_NICE: 'abc' })).toBeNull();
  });
});
