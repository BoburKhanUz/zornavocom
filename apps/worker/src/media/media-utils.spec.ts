import { createServer, type Server } from 'node:net';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ClamdScanner } from './clamav';
import {
  compareFingerprints,
  decodeFingerprint,
  DUPLICATE_THRESHOLD,
  encodeFingerprint,
} from './fingerprint';
import { computeGain, parseLoudnorm } from './loudness';
import { parseProbe, sniffBuffer, type ProbeResult } from './probe';
import { validateMedia, type MediaLimits } from './validation';
import { computePeaks } from './waveform';

const LIMITS: MediaLimits = {
  minAudioDurationSec: 1,
  maxAudioDurationSec: 3600,
  maxVideoDurationSec: 1800,
  maxAudioBitrateKbps: 10000,
  maxVideoBitrateKbps: 60000,
  maxVideoHeight: 2160,
  minCoverSidePx: 640,
  maxImagePixels: 64_000_000,
};

describe('sniffBuffer (magic bytes)', () => {
  const pad = (b: number[] | Buffer) => Buffer.concat([Buffer.from(b), Buffer.alloc(32)]);
  it.each([
    ['wav', pad(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE')]))],
    ['flac', pad(Buffer.from('fLaC'))],
    ['mp3', pad(Buffer.from('ID3'))],
    ['mp3', pad([0xff, 0xfb, 0x90, 0x00])],
    ['jpeg', pad([0xff, 0xd8, 0xff, 0xe0])],
    ['png', pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    ['webp', pad(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]))],
    ['mp4', pad(Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom')]))],
    ['pdf', pad(Buffer.from('%PDF-1.7'))],
  ])('%s', (type, buf) => expect(sniffBuffer(buf)).toBe(type));
  it("noma'lum → null", () => {
    expect(sniffBuffer(pad(Buffer.from('<html><script>')))).toBeNull();
    expect(sniffBuffer(Buffer.from([0x4d, 0x5a, 0x90, 0]))).toBeNull(); // PE (exe)
  });
});

const audioProbe = (
  over: Record<string, unknown> = {},
  stream: Record<string, unknown> = {},
): ProbeResult =>
  parseProbe({
    format: {
      format_name: 'wav',
      duration: '180.5',
      bit_rate: '1411200',
      size: '31000000',
      ...over,
    },
    streams: [
      {
        index: 0,
        codec_type: 'audio',
        codec_name: 'pcm_s16le',
        sample_rate: '44100',
        channels: 2,
        bits_per_sample: 16,
        ...stream,
      },
    ],
  });

describe('parseProbe / validateMedia', () => {
  it('ffprobe JSON tahlili', () => {
    const p = audioProbe();
    expect(p.formatName).toBe('wav');
    expect(p.durationSec).toBeCloseTo(180.5);
    expect(p.streams[0]).toMatchObject({
      codecType: 'audio',
      sampleRate: 44100,
      channels: 2,
      attachedPic: false,
    });
    expect(() => parseProbe({})).toThrow();
  });
  it("yaroqli WAV o'tadi", () => {
    expect(
      validateMedia('audio_original', 'track_audio', 'wav', audioProbe(), LIMITS),
    ).toMatchObject({ ok: true, mime: 'audio/wav', flags: [] });
  });
  it('magic bytes ↔ ffprobe mos kelmasa rad etiladi (polyglot)', () => {
    expect(
      validateMedia(
        'audio_original',
        'track_audio',
        'wav',
        audioProbe({ format_name: 'mp3' }),
        LIMITS,
      ),
    ).toMatchObject({ ok: false, code: 'TYPE_MISMATCH' });
  });
  it('davomiylik chegaralari', () => {
    expect(
      validateMedia(
        'audio_original',
        'track_audio',
        'wav',
        audioProbe({ duration: '0.5' }),
        LIMITS,
      ),
    ).toMatchObject({ ok: false, code: 'TOO_SHORT' });
    expect(
      validateMedia(
        'audio_original',
        'track_audio',
        'wav',
        audioProbe({ duration: '4000' }),
        LIMITS,
      ),
    ).toMatchObject({ ok: false, code: 'TOO_LONG' });
  });
  it("past sifatli mp3 — belgilar bilan o'tadi", () => {
    const r = validateMedia(
      'audio_original',
      'track_audio',
      'mp3',
      audioProbe(
        { format_name: 'mp3', bit_rate: '128000', duration: '20' },
        { codec_name: 'mp3', sample_rate: '22050' },
      ),
      LIMITS,
    );
    expect(r.ok).toBe(true);
    if (r.ok)
      expect(r.flags).toEqual(
        expect.arrayContaining([
          'low_bitrate_lossy',
          'lossy_source',
          'low_sample_rate',
          'short_track',
        ]),
      );
  });
  it('audio faylda video oqimi — rad', () => {
    const p = audioProbe();
    p.streams.push({
      index: 1,
      codecType: 'video',
      codecName: 'h264',
      width: 640,
      height: 480,
      attachedPic: false,
    });
    expect(validateMedia('audio_original', 'track_audio', 'wav', p, LIMITS)).toMatchObject({
      ok: false,
      code: 'UNEXPECTED_VIDEO_STREAM',
    });
  });
  it("muqova: kichik rasm rad, kvadrat bo'lmagan — belgi", () => {
    const img = (w: number, h: number) =>
      parseProbe({
        format: { format_name: 'jpeg_pipe' },
        streams: [{ index: 0, codec_type: 'video', codec_name: 'mjpeg', width: w, height: h }],
      });
    expect(validateMedia('image_original', 'cover', 'jpeg', img(300, 300), LIMITS)).toMatchObject({
      ok: false,
      code: 'IMAGE_TOO_SMALL',
    });
    expect(validateMedia('image_original', 'cover', 'jpeg', img(3000, 2000), LIMITS)).toMatchObject(
      { ok: true, flags: ['cover_not_square'] },
    );
    expect(validateMedia('image_original', 'cover', 'png', img(3000, 3000), LIMITS)).toMatchObject({
      ok: false,
      code: 'TYPE_MISMATCH',
    });
  });
  it("video: kodek va o'lcham", () => {
    const vid = (codec: string, w: number, h: number) =>
      parseProbe({
        format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '200', bit_rate: '5000000' },
        streams: [{ index: 0, codec_type: 'video', codec_name: codec, width: w, height: h }],
      });
    expect(
      validateMedia('video_original', 'video', 'mp4', vid('h264', 1920, 1080), LIMITS),
    ).toMatchObject({ ok: true, flags: ['no_audio'] });
    expect(
      validateMedia('video_original', 'video', 'mp4', vid('gif', 1920, 1080), LIMITS),
    ).toMatchObject({ ok: false, code: 'UNSUPPORTED_VIDEO_CODEC' });
    expect(
      validateMedia('video_original', 'video', 'mp4', vid('h264', 7680, 4320), LIMITS),
    ).toMatchObject({ ok: false, code: 'RESOLUTION_TOO_HIGH' });
  });
  it('video reklama kreativi: davomiylik `video_ad_max_duration_sec` bilan cheklanadi (W34)', () => {
    const vid = (dur: string) =>
      parseProbe({
        format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: dur, bit_rate: '3000000' },
        streams: [{ index: 0, codec_type: 'video', codec_name: 'h264', width: 1280, height: 720 }],
      });
    expect(
      validateMedia('video_original', 'ad_creative', 'mp4', vid('200'), LIMITS, {
        maxAdVideoDurationSec: 60,
      }),
    ).toMatchObject({ ok: false, code: 'AD_VIDEO_TOO_LONG' });
    expect(
      validateMedia('video_original', 'ad_creative', 'mp4', vid('15'), LIMITS, {
        maxAdVideoDurationSec: 60,
      }),
    ).toMatchObject({ ok: true });
    // Oddiy klipga reklama chegarasi qo'llanmaydi.
    expect(
      validateMedia('video_original', 'video', 'mp4', vid('200'), LIMITS, {
        maxAdVideoDurationSec: 60,
      }),
    ).toMatchObject({ ok: true });
  });
  it("sniff bo'lmasa / probe bo'lmasa", () => {
    expect(
      validateMedia('audio_original', 'track_audio', null, audioProbe(), LIMITS),
    ).toMatchObject({ ok: false, code: 'UNKNOWN_FILE_TYPE' });
    expect(validateMedia('audio_original', 'track_audio', 'wav', null, LIMITS)).toMatchObject({
      ok: false,
      code: 'MALFORMED_MEDIA',
    });
  });
});

describe('loudness (EBU R128)', () => {
  const stderr = (i: string, tp: string) =>
    `[Parsed_loudnorm_0 @ 0x1]\n{\n "input_i" : "${i}",\n "input_tp" : "${tp}",\n "input_lra" : "5.10",\n "input_thresh" : "-30.00",\n "output_i" : "-14.0"\n}\n`;
  it('loudnorm JSON tahlili va gain', () => {
    const r = parseLoudnorm(stderr('-20.00', '-3.00'), -14);
    expect(r).toMatchObject({ integratedLufs: -20, truePeakDb: -3, lra: 5.1, targetLufs: -14 });
    expect(r.gainDb).toBe(2); // true peak −1 dBTP dan oshmasin
  });
  it("baland trek pasaytiriladi, jimjitlik o'zgarmaydi", () => {
    expect(computeGain(-8, 0, -14)).toBe(-6);
    expect(computeGain(-20, -10, -14)).toBe(6);
    expect(parseLoudnorm(stderr('-inf', '-inf'), -14).gainDb).toBe(0);
  });
  it("JSON yo'q — xato", () => expect(() => parseLoudnorm('no json', -14)).toThrow());
});

describe('fingerprint', () => {
  const rnd = (n: number, seed: number) => {
    const a = new Uint32Array(n);
    let x = seed;
    for (let i = 0; i < n; i++) a[i] = x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return a;
  };
  it('encode/decode', () => {
    const raw = rnd(100, 7);
    const fp = encodeFingerprint(raw);
    expect(decodeFingerprint(fp.encoded)).toEqual(raw);
    expect(fp.hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it("bir xil (siljigan) iz — dublikat, boshqasi — yo'q", () => {
    const a = rnd(300, 1);
    const shifted = a.slice(5);
    const r = compareFingerprints(a, shifted);
    expect(r.score).toBe(1);
    expect(r.offset).toBe(5);
    expect(compareFingerprints(a, rnd(300, 2)).score).toBeLessThan(DUPLICATE_THRESHOLD);
    expect(compareFingerprints(a, a.slice(0, 5)).score).toBe(0); // juda qisqa
  });
});

describe('waveform', () => {
  it('peaklar 0..255 ga normallanadi', () => {
    const pcm = Buffer.alloc(4000 * 2);
    for (let i = 0; i < 4000; i++)
      pcm.writeInt16LE(Math.round(Math.sin(i / 10) * (i < 2000 ? 8000 : 16000)), i * 2);
    const p = computePeaks(pcm, 20);
    expect(p).toHaveLength(20);
    expect(Math.max(...p)).toBe(255);
    expect(p[0]).toBeGreaterThan(100);
    expect(p[0]).toBeLessThan(140);
    expect(computePeaks(Buffer.alloc(0), 10)).toEqual(new Array(10).fill(0));
  });
});

describe('ClamdScanner (clamd test double)', () => {
  let server: Server;
  let port: number;
  let dir: string;
  let received: Buffer;
  let reply: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'clam-'));
    server = createServer((sock) => {
      const chunks: Buffer[] = [];
      sock.on('data', (d) => {
        chunks.push(d);
        const all = Buffer.concat(chunks);
        if (all.length >= 14 && all.subarray(all.length - 4).equals(Buffer.alloc(4))) {
          received = all;
          sock.end(`stream: ${reply}\0`);
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    port = (server.address() as { port: number }).port;
  });
  afterAll(async () => {
    server.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('toza fayl — INSTREAM protokoli bilan', async () => {
    reply = 'OK';
    const f = join(dir, 'a.bin');
    await writeFile(f, Buffer.from('hello'));
    await expect(new ClamdScanner({ host: '127.0.0.1', port }, 5000).scanFile(f)).resolves.toEqual({
      clean: true,
    });
    expect(received.subarray(0, 10).toString()).toBe('zINSTREAM\0');
    expect(received.readUInt32BE(10)).toBe(5);
    expect(received.subarray(14, 19).toString()).toBe('hello');
  });
  it('EICAR — zararli', async () => {
    reply = 'Eicar-Test-Signature FOUND';
    const f = join(dir, 'eicar.txt');
    await writeFile(f, 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
    await expect(new ClamdScanner({ host: '127.0.0.1', port }, 5000).scanFile(f)).resolves.toEqual({
      clean: false,
      signature: 'Eicar-Test-Signature',
    });
  });
  it('clamd ishlamasa — xato (fail closed, skip emas)', async () => {
    const f = join(dir, 'b.bin');
    await writeFile(f, 'x');
    await expect(
      new ClamdScanner({ host: '127.0.0.1', port: 1 }, 2000).scanFile(f),
    ).rejects.toThrow(/clamd/);
  });
  it('kutilmagan javob — xato', () => {
    expect(() => ClamdScanner.parseReply('INSTREAM size limit exceeded. ERROR')).toThrow();
  });
});
