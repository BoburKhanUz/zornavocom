import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { createDecipheriv } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeFingerprint, compareFingerprints } from '../src/media/fingerprint';
import { AUDIO_RENDITIONS, newContentKey, transcodeAudioHls } from '../src/media/hls';
import { renderImageVariants } from '../src/media/image';
import { analyzeLoudness } from '../src/media/loudness';
import { ffprobe, sniffFile } from '../src/media/probe';
import { computeWaveform } from '../src/media/waveform';

const execFileAsync = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH ?? '/usr/bin/ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH ?? '/usr/bin/ffprobe';
const haveFfmpeg = existsSync(FFMPEG) && existsSync(FFPROBE);
const d = haveFfmpeg ? describe : describe.skip;

/** HLS AES-128-CBC (PKCS7). */
export function decryptSegment(data: Buffer, key: Buffer, iv: Buffer): Buffer {
  const decipher = createDecipheriv('aes-128-cbc', key, iv);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

/** Playlist: har segment uchun amaldagi EXT-X-KEY IV'si (bo'lmasa — media sequence raqami, HLS spec 5.2). */
export function parsePlaylist(text: string) {
  const lines = text.split('\n').map((l) => l.trim());
  const seq = Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(text)?.[1] ?? 0);
  const keyLine = lines.find((l) => l.startsWith('#EXT-X-KEY'));
  const segments: { uri: string; iv: Buffer }[] = [];
  let iv: Buffer | null = null;
  for (const l of lines) {
    if (l.startsWith('#EXT-X-KEY')) {
      const m = /IV=0x([0-9a-fA-F]{32})/.exec(l);
      iv = m ? Buffer.from(m[1], 'hex') : null;
    } else if (l && !l.startsWith('#')) {
      const n = seq + segments.length;
      const fallback = Buffer.alloc(16);
      fallback.writeUInt32BE(n, 12);
      segments.push({ uri: l, iv: iv ?? fallback });
    }
  }
  return { seq, keyLine, segments };
}

d('media: haqiqiy ffmpeg bilan (5 s sinus)', () => {
  let dir: string;
  let sine: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'hls-int-'));
    sine = join(dir, 'sine.wav');
    execFileSync(FFMPEG, [
      '-hide_banner',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=5:sample_rate=44100',
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      sine,
    ]);
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('sniff + ffprobe', async () => {
    expect(await sniffFile(sine)).toBe('wav');
    const p = await ffprobe(FFPROBE, sine, 30_000);
    expect(p.formatName).toBe('wav');
    expect(p.durationSec).toBeCloseTo(5, 1);
  });

  it('AES-128 HLS: playlist kalit URI bilan, segmentlar shifrlangan, kalit bilan ochiladi va ijro etiladi', async () => {
    const out = join(dir, 'hls');
    await mkdir(out);
    const key = newContentKey();
    // Kalit serveri (API /media/keys/:id o'rnida)
    let keyRequests = 0;
    const server: Server = createServer((req, res) => {
      keyRequests++;
      if (req.url === '/media/keys/k1') {
        res.writeHead(200, { 'content-type': 'application/octet-stream' });
        res.end(key);
      } else {
        res.writeHead(403);
        res.end();
      }
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const port = (server.address() as { port: number }).port;
    try {
      const keyUri = `http://127.0.0.1:${port}/media/keys/k1`;
      const r = AUDIO_RENDITIONS.find((x) => x.quality === 'normal')!;
      const hls = await transcodeAudioHls(FFMPEG, sine, out, r, { key, keyUri }, 120_000);
      const text = await readFile(join(out, hls.playlist), 'utf8');
      const pl = parsePlaylist(text);
      expect(text).toContain('#EXT-X-PLAYLIST-TYPE:VOD');
      expect(text).toContain('#EXT-X-ENDLIST');
      expect(pl.keyLine).toContain('METHOD=AES-128');
      expect(pl.keyLine).toContain(`URI="${keyUri}"`);
      expect(pl.segments.map((x) => x.uri)).toEqual(hls.segments);
      expect(pl.segments.length).toBeGreaterThanOrEqual(1);
      // Kalit fayli playlist yonida qolmaydi (yuklanmaydi): faqat .ts va .m3u8 yuklanadi
      expect(hls.segments.every((s) => s.endsWith('.ts'))).toBe(true);

      // Xuddi shu sozlamalar bilan shifrsiz kodlash — natija bayt-baayt bir xil bo'lishi kerak (AAC/TS deterministik).
      const ref = join(dir, 'ref');
      await mkdir(ref);
      execFileSync(FFMPEG, [
        '-hide_banner',
        '-v',
        'error',
        '-y',
        '-i',
        sine,
        '-map',
        '0:a:0',
        '-vn',
        '-sn',
        '-dn',
        '-map_metadata',
        '-1',
        '-c:a',
        'aac',
        '-b:a',
        `${r.kbps}k`,
        '-ar',
        '44100',
        '-ac',
        '2',
        '-f',
        'hls',
        '-hls_time',
        '6',
        '-hls_playlist_type',
        'vod',
        '-hls_segment_type',
        'mpegts',
        '-hls_flags',
        'independent_segments',
        '-hls_segment_filename',
        join(ref, 'seg_%05d.ts'),
        join(ref, 'index.m3u8'),
      ]);
      const plain: Buffer[] = [];
      for (const seg of pl.segments) {
        const enc = await readFile(join(out, seg.uri));
        // MPEG-TS sinxron bayti (0x47) shifrlangan faylda yo'q
        expect(enc[0] === 0x47 && enc[188] === 0x47).toBe(false);
        const dec = decryptSegment(enc, key, seg.iv);
        expect(dec.length % 188).toBe(0);
        for (let o = 0; o < dec.length; o += 188) expect(dec[o]).toBe(0x47);
        expect(dec.equals(await readFile(join(ref, seg.uri)))).toBe(true);
        plain.push(dec);
      }
      // Noto'g'ri kalit bilan ochilmaydi (padding xatosi yoki buzilgan TS)
      const first = await readFile(join(out, pl.segments[0].uri));
      let wrongOk = true;
      try {
        const bad = decryptSegment(first, Buffer.alloc(16, 9), pl.segments[0].iv);
        wrongOk = bad.equals(plain[0]);
      } catch {
        wrongOk = false;
      }
      expect(wrongOk).toBe(false);
      const ts = join(dir, 'decrypted.ts');
      await writeFile(ts, Buffer.concat(plain));
      const probe = await ffprobe(FFPROBE, ts, 30_000);
      const a = probe.streams.find((s) => s.codecType === 'audio');
      expect(a?.codecName).toBe('aac');
      expect(a?.sampleRate).toBe(44100);
      expect(a?.channels).toBe(2);
      expect(probe.durationSec).toBeGreaterThan(4.5);
      expect(probe.durationSec).toBeLessThan(5.6);

      // To'liq ijro: ffmpeg playlist'ni HTTP kalit bilan dekodlaydi
      // (asinxron: kalit serveri shu jarayonda — execFileSync event loop'ni bloklab qo'yardi)
      const { stderr } = await execFileAsync(
        FFMPEG,
        [
          '-hide_banner',
          '-v',
          'error',
          '-allowed_extensions',
          'ALL',
          '-protocol_whitelist',
          'file,http,tcp,crypto',
          '-i',
          join(out, 'index.m3u8'),
          '-f',
          'null',
          '-',
        ],
        { timeout: 60_000 },
      );
      expect(stderr.trim()).toBe('');
      expect(keyRequests).toBeGreaterThanOrEqual(1);
    } finally {
      server.close();
    }
  });

  it('loudness, waveform, barmoq izi', async () => {
    const loud = await analyzeLoudness(FFMPEG, sine, -14, 60_000);
    expect(loud.integratedLufs).toBeLessThan(0);
    expect(loud.integratedLufs).toBeGreaterThan(-30);
    expect(loud.truePeakDb).toBeLessThan(1);
    const wf = await computeWaveform(FFMPEG, sine, 60_000);
    expect(wf).toHaveLength(200);
    expect(Math.max(...wf)).toBe(255);
    const fp1 = await computeFingerprint({ ffmpeg: FFMPEG }, sine, 60_000);
    const fp2 = await computeFingerprint({ ffmpeg: FFMPEG }, sine, 60_000);
    expect(fp1?.raw.length).toBeGreaterThan(10);
    expect(fp1?.hash).toBe(fp2?.hash);
    expect(compareFingerprints(fp1!.raw, fp2!.raw).score).toBe(1);
  });

  it('muqova variantlari: WebP + JPEG, EXIF/metadata olib tashlanadi', async () => {
    const plainJpg = join(dir, 'plain.jpg');
    execFileSync(FFMPEG, [
      '-hide_banner',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=1000x1000:rate=1',
      '-frames:v',
      '1',
      plainJpg,
    ]);
    // APP1 (Exif) segmentini qo'lda qo'shamiz: GPS/kamera ma'lumoti o'rnida maxfiy matn.
    const jpg = await readFile(plainJpg);
    const payload = Buffer.concat([
      Buffer.from('Exif\0\0'),
      Buffer.from('II*\0'),
      Buffer.from('GPS 41.31N 69.24E SECRET-EXIF-MARKER'),
    ]);
    const app1 = Buffer.concat([
      Buffer.from([0xff, 0xe1]),
      Buffer.from([(payload.length + 2) >> 8, (payload.length + 2) & 0xff]),
      payload,
    ]);
    const src = join(dir, 'cover.jpg');
    await writeFile(src, Buffer.concat([jpg.subarray(0, 2), app1, jpg.subarray(2)]));
    expect((await readFile(src)).includes('SECRET-EXIF-MARKER')).toBe(true);
    const out = join(dir, 'img');
    await mkdir(out);
    const vars = await renderImageVariants(
      FFMPEG,
      src,
      out,
      300,
      true,
      { width: 1000, height: 1000 },
      60_000,
    );
    expect(vars.map((v) => v.format)).toEqual(['webp', 'jpeg']);
    for (const v of vars) {
      expect((await readFile(v.path)).includes('SECRET-EXIF-MARKER')).toBe(false);
      expect((await readFile(v.path)).includes('Exif')).toBe(false);
      const meta = execFileSync(
        FFPROBE,
        ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', v.path],
        { encoding: 'utf8' },
      );
      const j = JSON.parse(meta) as { streams: { width: number; height: number }[] };
      expect([j.streams[0].width, j.streams[0].height]).toEqual([300, 300]);
    }
    expect(await sniffFile(vars[0].path)).toBe('webp');
    expect(await sniffFile(vars[1].path)).toBe('jpeg');
  });
});
