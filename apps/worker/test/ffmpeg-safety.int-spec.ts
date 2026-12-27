/**
 * SEC2-N05: ffprobe/ffmpeg `-protocol_whitelist file,crypto` — playlist ichidagi tarmoq havolalari ochilmaydi.
 * Haqiqiy ffmpeg kerak; bo'lmasa o'tkazib yuboriladi.
 */
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../src/common/exec';
import { safeInput } from '../src/media/ffmpeg-safety';
import { ffprobe } from '../src/media/probe';

const has = (bin: string) => {
  try {
    execFileSync(bin, ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const d = has('ffmpeg') && has('ffprobe') ? describe : describe.skip;

d('SEC2-N05 ffmpeg protocol whitelist', () => {
  let dir: string;
  let server: Server;
  let port = 0;
  let connections = 0;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'zv-n05-'));
    server = createServer((s) => {
      connections++;
      s.destroy();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    port = (server.address() as { port: number }).port;
  });
  afterAll(async () => {
    server.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('mahalliy fayl ochiladi', async () => {
    const wav = join(dir, 'ok.wav');
    await run(
      'ffmpeg',
      [
        '-hide_banner',
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=44100:cl=stereo',
        '-t',
        '1',
        wav,
      ],
      { timeoutMs: 30_000 },
    );
    const p = await ffprobe('ffprobe', wav, 30_000);
    expect(p.streams[0]?.codecType).toBe('audio');
    await run(
      'ffmpeg',
      ['-hide_banner', '-nostdin', '-v', 'error', ...safeInput(wav), '-f', 'null', '-'],
      { timeoutMs: 30_000 },
    );
  });

  it('playlist ichidagi http havolasi ochilmaydi (ffprobe va ffmpeg)', async () => {
    const m3u8 = join(dir, 'evil.m3u8');
    await writeFile(
      m3u8,
      `#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\nhttp://127.0.0.1:${port}/seg.ts\n#EXT-X-ENDLIST\n`,
    );
    await expect(ffprobe('ffprobe', m3u8, 30_000)).rejects.toThrow();
    await expect(
      run(
        'ffmpeg',
        ['-hide_banner', '-nostdin', '-v', 'error', ...safeInput(m3u8), '-f', 'null', '-'],
        { timeoutMs: 30_000 },
      ),
    ).rejects.toThrow();
    expect(connections).toBe(0);
  });

  it("kirish yo'li sifatida tarmoq protokoli (tcp:) rad etiladi — ulanish yo'q", async () => {
    const url = `tcp://127.0.0.1:${port}`;
    await expect(ffprobe('ffprobe', url, 10_000)).rejects.toThrow(/whitelist|Protocol|Invalid/i);
    await expect(
      run(
        'ffmpeg',
        ['-hide_banner', '-nostdin', '-v', 'error', ...safeInput(url), '-f', 'null', '-'],
        { timeoutMs: 10_000 },
      ),
    ).rejects.toThrow();
    expect(connections).toBe(0);
  });
});
