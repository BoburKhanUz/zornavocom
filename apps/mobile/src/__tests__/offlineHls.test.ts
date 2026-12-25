import { createCipheriv, randomBytes } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { ClientDownloadLicense } from '@zornavo/shared';
import {
  createOfflineDownloads,
  DownloadError,
  trustedKeyId,
  type DownloadProgress,
} from '@/features/offlineDownloads';
import {
  adtsToM4a,
  concatBytes,
  decryptSegment,
  demuxTsToAdts,
  HlsError,
  parseAttributes,
  parsePlaylist,
  pickVariant,
  resolveUri,
  rewritePlaylist,
  segmentIv,
} from '@/lib/offline/hls';
import { createOfflineStore, type OfflineFs } from '@/lib/offline/store';

/**
 * Fikstura: worker bilan bir xil ffmpeg parametrlari (`apps/worker/src/media/hls.ts`): AAC, MPEG-TS segmentlar,
 * `-hls_key_info_file` bilan AES-128. 3 soniyalik sinus, 1 soniyalik segmentlar.
 */
const FIX = join(__dirname, 'fixtures', 'hls');
const fixture = (name: string) => new Uint8Array(readFileSync(join(FIX, name)));
const KEY_ID = '7b0c1d2e-3f40-4a5b-8c6d-7e8f90a1b2c3';
const T1 = 'a3000000-0000-4000-8000-000000000001';
const BASE = 'https://cdn.test/hls/t1/128/index.m3u8?exp=99&p=%2Fhls%2Ft1%2F128%2F&sig=abc';
const random = (n: number) => new Uint8Array(randomBytes(n));

/** ADTS kadrlar zanjiri: har bir kadr uzunligi bo'yicha oxirigacha aniq yetib boriladi. */
function adtsFrames(b: Uint8Array): number {
  let off = 0;
  let n = 0;
  while (off < b.length) {
    if (b[off] !== 0xff || (b[off + 1]! & 0xf6) !== 0xf0) throw new Error(`bad sync at ${off}`);
    const len = ((b[off + 3]! & 0x03) << 11) | (b[off + 4]! << 3) | (b[off + 5]! >> 5);
    if (len < 7) throw new Error('bad frame length');
    off += len;
    n++;
  }
  if (off !== b.length) throw new Error('trailing bytes');
  return n;
}

describe('HLS playlist', () => {
  it('parses attributes with quoted commas', () => {
    expect(parseAttributes('METHOD=AES-128,URI="https://a/b?x=1,2",IV=0x01')).toEqual({
      METHOD: 'AES-128',
      URI: 'https://a/b?x=1,2',
      IV: '0x01',
    });
  });

  it('parses the worker media playlist and carries the CDN signature to segments', () => {
    const p = parsePlaylist(new TextDecoder().decode(fixture('index.m3u8')), BASE);
    if (p.kind !== 'media') throw new Error('expected media');
    expect(p.endList).toBe(true);
    expect(p.segments).toHaveLength(4);
    expect(p.segments[0]!.uri).toBe(
      'https://cdn.test/hls/t1/128/seg_00000.tsseg?exp=99&p=%2Fhls%2Ft1%2F128%2F&sig=abc',
    );
    expect(p.segments[0]!.key).toMatchObject({
      method: 'AES-128',
      uri: `https://api.test/media/keys/${KEY_ID}`,
    });
    expect(p.segments.map((s) => s.seq)).toEqual([0, 1, 2, 3]);
    expect(p.segments[1]!.duration).toBeCloseTo(0.998, 3);
  });

  it('parses master playlists and picks the best variant under a cap', () => {
    const text =
      '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=320000,CODECS="mp4a.40.2"\n320/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=128000\n128/index.m3u8\n';
    const p = parsePlaylist(text, 'https://cdn.test/a/master.m3u8?sig=1');
    if (p.kind !== 'master') throw new Error('expected master');
    expect(pickVariant(p)).toBe('https://cdn.test/a/320/index.m3u8?sig=1');
    expect(pickVariant(p, 200_000)).toBe('https://cdn.test/a/128/index.m3u8?sig=1');
    expect(pickVariant(p, 1)).toBe('https://cdn.test/a/128/index.m3u8?sig=1');
  });

  it('rejects invalid, byte-range and SAMPLE-AES playlists', () => {
    expect(() => parsePlaylist('not a playlist', BASE)).toThrow(HlsError);
    expect(() => parsePlaylist('#EXTM3U\n#EXT-X-ENDLIST\n', BASE)).toThrow('PLAYLIST_INVALID');
    expect(() =>
      parsePlaylist('#EXTM3U\n#EXTINF:1,\n#EXT-X-BYTERANGE:100@0\na.ts\n', BASE),
    ).toThrow('BYTERANGE_UNSUPPORTED');
    expect(() =>
      parsePlaylist('#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="k"\n#EXTINF:1,\na.ts\n', BASE),
    ).toThrow('UNSUPPORTED_ENCRYPTION');
    expect(() =>
      parsePlaylist('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128\n#EXTINF:1,\na.ts\n', BASE),
    ).toThrow('PLAYLIST_INVALID');
    expect(() => parsePlaylist('#EXTM3U\nseg.ts\n', BASE)).toThrow('PLAYLIST_INVALID');
  });

  it('keeps absolute segment URIs as-is and does not leak the signature to them', () => {
    expect(resolveUri(BASE, 'https://other.test/x.ts')).toBe('https://other.test/x.ts');
    expect(resolveUri(BASE, 'x.ts?own=1')).toBe('https://cdn.test/hls/t1/128/x.ts?own=1');
  });

  it('derives the IV from the media sequence when none is given', () => {
    const p = parsePlaylist(
      '#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:258\n#EXT-X-KEY:METHOD=AES-128,URI="https://api.test/k"\n#EXTINF:1,\na.ts\n#EXT-X-ENDLIST\n',
      BASE,
    );
    if (p.kind !== 'media') throw new Error('expected media');
    expect(Buffer.from(segmentIv(p.segments[0]!)).toString('hex')).toBe(
      '00000000000000000000000000000102',
    );
  });

  it('rewrites to a local playlist with file:// segments, a local key URI and explicit IVs', () => {
    const p = parsePlaylist(
      '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-MEDIA-SEQUENCE:7\n#EXT-X-KEY:METHOD=AES-128,URI="https://api.test/k"\n#EXTINF:6.0,\na.ts\n#EXTINF:2.5,\nb.ts\n#EXT-X-ENDLIST\n',
      BASE,
    );
    if (p.kind !== 'media') throw new Error('expected media');
    const out = rewritePlaylist(
      p,
      (_s, i) => `file:///data/offline/${T1}/${i}.ts`,
      'zornavo-key://k"1',
    );
    expect(out).toBe(
      [
        '#EXTM3U',
        '#EXT-X-VERSION:3',
        '#EXT-X-TARGETDURATION:6',
        '#EXT-X-MEDIA-SEQUENCE:7',
        '#EXT-X-PLAYLIST-TYPE:VOD',
        '#EXT-X-KEY:METHOD=AES-128,URI="zornavo-key://k%221",IV=0x00000000000000000000000000000007',
        '#EXTINF:6.000,',
        `file:///data/offline/${T1}/0.ts`,
        '#EXT-X-KEY:METHOD=AES-128,URI="zornavo-key://k%221",IV=0x00000000000000000000000000000008',
        '#EXTINF:2.500,',
        `file:///data/offline/${T1}/1.ts`,
        '#EXT-X-ENDLIST',
        '',
      ].join('\n'),
    );
    // Qayta tahlil qilinadi va IV'lar saqlanadi.
    const again = parsePlaylist(out, 'file:///data/offline/x/index.m3u8');
    if (again.kind !== 'media') throw new Error('expected media');
    expect(again.segments.map((s) => Buffer.from(segmentIv(s)).toString('hex').slice(-2))).toEqual([
      '07',
      '08',
    ]);
  });
});

describe('AES-128 segments → AAC', () => {
  it('decrypts the ffmpeg segments and repackages them as a valid ADTS stream', () => {
    const key = fixture('k.key');
    const iv = new Uint8Array(16);
    const parts = ['seg_00000.tsseg', 'seg_00001.tsseg', 'seg_00002.tsseg', 'seg_00003.tsseg'].map(
      (f) => demuxTsToAdts(decryptSegment(fixture(f), key, iv)),
    );
    const frames = parts.map(adtsFrames);
    // 3 s × 44100 / 1024 ≈ 130 kadr.
    expect(frames.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(125);
    expect(frames.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(135);
  });

  it('fails with a wrong key and on non-TS data', () => {
    expect(() =>
      demuxTsToAdts(decryptSegment(fixture('seg_00001.tsseg'), random(16), new Uint8Array(16))),
    ).toThrow();
    expect(() => demuxTsToAdts(new Uint8Array(188 * 2))).toThrow('TS_INVALID');
    expect(() =>
      decryptSegment(new Uint8Array(32), new Uint8Array(32), new Uint8Array(16)),
    ).toThrow('UNSUPPORTED_ENCRYPTION');
  });

  it('round-trips with an encrypter (PKCS7) and sequence IV', () => {
    const key = random(16);
    const iv = Buffer.alloc(16);
    iv[15] = 5;
    const plain = fixture('seg_00001.tsseg');
    const c = createCipheriv('aes-128-cbc', key, iv);
    const enc = new Uint8Array(Buffer.concat([c.update(plain), c.final()]));
    expect(Buffer.from(decryptSegment(enc, key, new Uint8Array(iv)))).toEqual(Buffer.from(plain));
  });
});

function topBoxes(b: Uint8Array) {
  const out: { type: string; start: number; size: number }[] = [];
  for (let off = 0; off + 8 <= b.length;) {
    const size = Buffer.from(b.subarray(off, off + 4)).readUInt32BE(0);
    out.push({
      type: Buffer.from(b.subarray(off + 4, off + 8)).toString('ascii'),
      start: off,
      size,
    });
    if (size < 8) throw new Error('bad box');
    off += size;
  }
  return out;
}

describe('ADTS → M4A', () => {
  const adts = () => {
    const key = fixture('k.key');
    return concatBytes(
      [0, 1, 2, 3].map((i) =>
        demuxTsToAdts(decryptSegment(fixture(`seg_0000${i}.tsseg`), key, new Uint8Array(16))),
      ),
    );
  };

  it('writes ftyp + moov (faststart) + mdat with a consistent sample table', () => {
    const a = adts();
    const frames = adtsFrames(a);
    const m4a = adtsToM4a(a);
    const boxes = topBoxes(m4a);
    expect(boxes.map((b) => b.type)).toEqual(['ftyp', 'moov', 'mdat']);
    expect(boxes.reduce((n, b) => n + b.size, 0)).toBe(m4a.length);
    const buf = Buffer.from(m4a);
    // stco → mdat ma'lumotining boshi; stsz soni = kadrlar soni; mdhd timescale 44100.
    const stco = buf.indexOf('stco');
    expect(buf.readUInt32BE(stco + 12)).toBe(boxes[2]!.start + 8);
    const stsz = buf.indexOf('stsz');
    expect(buf.readUInt32BE(stsz + 12)).toBe(frames);
    const mdhd = buf.indexOf('mdhd');
    expect(buf.readUInt32BE(mdhd + 16)).toBe(44100);
    expect(buf.readUInt32BE(mdhd + 20)).toBe(frames * 1024);
    // AudioSpecificConfig: AAC-LC (2), 44.1 kHz (4), stereo (2) → 0x12 0x10.
    expect(buf.indexOf(Buffer.from([0x05, 0x02, 0x12, 0x10]))).toBeGreaterThan(0);
    // Birinchi kadr ADTS sarlavhasisiz yozilgan.
    expect(
      buf
        .subarray(boxes[2]!.start + 8, boxes[2]!.start + 8 + 16)
        .equals(Buffer.from(a.subarray(7, 23))),
    ).toBe(true);
  });

  it('rejects broken ADTS', () => {
    expect(() => adtsToM4a(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow('TS_INVALID');
    expect(() => adtsToM4a(adts().subarray(0, 100))).toThrow('TS_INVALID');
  });
});

describe('trusted key URI', () => {
  it('accepts only /media/keys/<licensed uuid>', () => {
    expect(trustedKeyId(`https://api.test/media/keys/${KEY_ID}`, [KEY_ID])).toBe(KEY_ID);
    expect(trustedKeyId(`https://api.test/v1/media/keys/${KEY_ID.toUpperCase()}`, [KEY_ID])).toBe(
      KEY_ID,
    );
    expect(trustedKeyId(`https://api.test/media/keys/${KEY_ID}`, [])).toBeNull();
    expect(trustedKeyId(`https://api.test/media/keys/${KEY_ID}/x`, [KEY_ID])).toBeNull();
    expect(trustedKeyId(`file:///media/keys/${KEY_ID}`, [KEY_ID])).toBeNull();
    expect(trustedKeyId('not a url', [KEY_ID])).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Yuklab olish holat mashinasi
// ---------------------------------------------------------------------------

function memoryFs(): OfflineFs & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    write: async (p, b) => void files.set(p, new Uint8Array(b)),
    read: async (p) => {
      const f = files.get(p);
      if (!f) throw new Error('ENOENT');
      return f;
    },
    exists: (p) => files.has(p),
    remove: (p) => void files.delete(p),
    list: (dir) =>
      [...files.keys()].filter((k) => k.startsWith(`${dir}/`)).map((k) => k.slice(dir.length + 1)),
    uri: (p) => `file:///cache/${p}`,
  };
}

function license(over: Partial<ClientDownloadLicense> = {}): ClientDownloadLicense {
  return {
    id: `lic-${T1}`,
    trackId: T1,
    deviceId: 'dev-1',
    status: 'active',
    quality: 'q128',
    keyVersion: 1,
    licenseExpiresAt: new Date(100_000).toISOString(),
    lastValidatedAt: null,
    url: BASE,
    urlExpiresAt: new Date(50_000).toISOString(),
    keyIds: [KEY_ID],
    track: null,
    ...over,
  } as ClientDownloadLicense;
}

function harness(
  lic: ClientDownloadLicense,
  opts: { now?: number; keyFails?: boolean; segmentFails?: string } = {},
) {
  const fs = memoryFs();
  const deviceKey = random(32);
  let now = opts.now ?? 1_000;
  const store = createOfflineStore({
    fs,
    keys: { getKey: async () => deviceKey },
    random,
    now: () => now,
  });
  const fetched: string[] = [];
  const keyRequests: string[] = [];
  const released: string[] = [];
  const revoked = new Set<string>();
  const progress: DownloadProgress[] = [];
  const dl = createOfflineDownloads({
    api: {
      request: async () => lic,
      validate: async (ids) => ({
        valid: ids
          .filter((i) => !revoked.has(i))
          .map((id) => ({ id, licenseExpiresAt: new Date(now + 100_000).toISOString() })),
        revoked: ids
          .filter((i) => revoked.has(i))
          .map((id) => ({ id, reason: 'subscription_expired' })),
      }),
      remove: async (id) => void released.push(id),
    },
    store,
    fetchBytes: async (url) => {
      fetched.push(url);
      const name = new URL(url).pathname.split('/').pop()!;
      if (opts.segmentFails === name) throw new Error('HTTP 500');
      return fixture(name);
    },
    fetchKey: async (id) => {
      keyRequests.push(id);
      if (opts.keyFails) throw new Error('HTTP 403');
      return fixture('k.key');
    },
    now: () => now,
    concurrency: 2,
  });
  return {
    fs,
    store,
    dl,
    fetched,
    keyRequests,
    released,
    revoked,
    progress,
    setNow: (n: number) => (now = n),
    onProgress: (p: DownloadProgress) => void progress.push(p),
  };
}

describe('offline HLS download state machine', () => {
  it('downloads playlist, key and segments, stores only AES-GCM ciphertext and plays back as .aac', async () => {
    const h = harness(license());
    const entry = await h.dl.download(T1, undefined, h.onProgress);
    expect(entry).toMatchObject({ trackId: T1, licenseId: `lic-${T1}`, licenseExpiresAt: 100_000 });
    expect(h.keyRequests).toEqual([KEY_ID]);
    expect(h.fetched[0]).toBe(BASE);
    expect(h.fetched.slice(1).sort()).toEqual(
      [0, 1, 2, 3].map(
        (i) =>
          `https://cdn.test/hls/t1/128/seg_0000${i}.tsseg?exp=99&p=%2Fhls%2Ft1%2F128%2F&sig=abc`,
      ),
    );
    const phases = h.progress.map((p) => p.phase);
    expect(phases[0]).toBe('licensing');
    expect(phases.slice(1, 3)).toEqual(['playlist', 'key']);
    expect(phases.slice(-3)).toEqual(['packaging', 'saving', 'done']);
    expect(h.progress.filter((p) => p.phase === 'segments').at(-1)).toEqual({
      phase: 'segments',
      done: 4,
      total: 4,
    });
    expect(h.released).toEqual([]);

    // Diskda: faqat shifrlangan fayl va manifest; kontent kaliti ham, shifrsiz AAC ham yo'q.
    const onDisk = [...h.fs.files.keys()].sort();
    expect(onDisk).toEqual([`offline/${T1}.zdl`, 'offline/manifest.json']);
    const blob = Buffer.from(h.fs.files.get(`offline/${T1}.zdl`)!);
    expect(blob.includes(Buffer.from(fixture('k.key')))).toBe(false);
    expect(blob.subarray(13, 15).equals(Buffer.from([0xff, 0xf1]))).toBe(false);

    const plain = await h.store.read(T1);
    expect(topBoxes(plain).map((b) => b.type)).toEqual(['ftyp', 'moov', 'mdat']);
    const uri = await h.store.openForPlayback(T1);
    // Tasodifiy nom (trek ID'si fayl tizimida ko'rinmaydi).
    expect(uri).toMatch(/^file:\/\/\/cache\/offline-tmp\/[0-9a-f]{32}\.m4a$/);
    const tmp = uri.replace('file:///cache/', '');
    expect(h.fs.files.has(tmp)).toBe(true);
    h.store.release(T1);
    expect(h.fs.files.has(tmp)).toBe(false);
  });

  it('does not request the key when the licence has expired or is not active', async () => {
    const expired = harness(license(), { now: 200_000 });
    await expect(expired.dl.download(T1)).rejects.toEqual(new DownloadError('LICENSE_EXPIRED'));
    expect(expired.keyRequests).toEqual([]);
    expect(expired.released).toEqual([`lic-${T1}`]);

    const pending = harness(license({ status: 'pending' }));
    await expect(pending.dl.download(T1)).rejects.toEqual(new DownloadError('LICENSE_EXPIRED'));
    expect(pending.keyRequests).toEqual([]);
  });

  it('refuses a key URI that is not a licensed /media/keys id (no token is sent)', async () => {
    const h = harness(license({ keyIds: ['00000000-0000-4000-8000-000000000000'] }));
    await expect(h.dl.download(T1)).rejects.toEqual(new DownloadError('KEY_NOT_ALLOWED'));
    expect(h.keyRequests).toEqual([]);
    expect(h.store.list()).toEqual([]);
    expect(h.released).toEqual([`lic-${T1}`]);
  });

  it('cleans up and releases the licence when the key or a segment fails', async () => {
    const k = harness(license(), { keyFails: true });
    await k.dl
      .download(T1, undefined, k.onProgress)
      .catch((e: unknown) => expect(e).toEqual(new DownloadError('KEY_FAILED')));
    expect(k.progress.at(-1)).toEqual({ phase: 'failed', error: 'KEY_FAILED' });
    expect(k.fs.files.size).toBe(0);
    expect(k.released).toEqual([`lic-${T1}`]);

    const s = harness(license(), { segmentFails: 'seg_00002.tsseg' });
    await expect(s.dl.download(T1)).rejects.toEqual(new DownloadError('FETCH_FAILED'));
    expect(s.fs.files.size).toBe(0);
    expect(s.released).toEqual([`lic-${T1}`]);
  });

  it('enforces expiry offline and deletes the file when validation revokes the licence', async () => {
    const h = harness(license());
    await h.dl.download(T1);
    h.setNow(150_000);
    expect(h.store.isLicenseValid(T1)).toBe(false);
    await expect(h.store.openForPlayback(T1)).rejects.toThrow('OFFLINE_LICENSE_EXPIRED');

    // Onlayn: obuna faol — litsenziya yangilanadi.
    expect(await h.dl.validate()).toEqual({ renewed: [T1], removed: [] });
    expect(h.store.isLicenseValid(T1)).toBe(true);

    // Obuna tugadi — fayl o'chiriladi.
    h.revoked.add(`lic-${T1}`);
    expect(await h.dl.validate()).toEqual({ renewed: [], removed: [T1] });
    expect(h.store.has(T1)).toBe(false);
    expect([...h.fs.files.keys()]).toEqual(['offline/manifest.json']);
  });

  it('falls back to UNSUPPORTED_FORMAT when no key fetcher is configured (web preview)', async () => {
    const store = createOfflineStore({
      fs: memoryFs(),
      keys: { getKey: async () => random(32) },
      random,
    });
    const released: string[] = [];
    const dl = createOfflineDownloads({
      api: {
        request: async () => license(),
        validate: async () => ({ valid: [], revoked: [] }),
        remove: async (id) => void released.push(id),
      },
      store,
      fetchBytes: async () => new Uint8Array(),
      now: () => 0,
    });
    await expect(dl.download(T1)).rejects.toEqual(new DownloadError('UNSUPPORTED_FORMAT'));
    expect(released).toEqual([`lic-${T1}`]);
  });
});
