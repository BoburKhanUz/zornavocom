import { cbc } from '@noble/ciphers/aes.js';

/**
 * Offline HLS: playlist tahlili, segment URL'lari, AES-128 (CBC, PKCS7) shifrini ochish, MPEG-TS → AAC → M4A.
 *
 * Tanlov — lokal HLS emas, har bir trek uchun bitta M4A fayl (ilova ichida AES-GCM bilan shifrlangan):
 * - iOS: AVPlayer `file://` HLS playlistdagi AES kalitini faqat AVAssetResourceLoader orqali (native modul) bera oladi;
 *   react-native-track-player 4.x da bunday hook yo'q, `file://` kalit esa kontent kalitini diskka shifrsiz qo'yadi.
 * - Android: ExoPlayer lokal shifrlangan HLS'ni o'ynaydi, lekin iOS bilan ikki xil yo'l bo'lardi; ADTS (`.aac`) faylda
 *   esa KotlinAudio standart sozlamasida seek ishlamaydi. MP4 (to'liq `stbl` sample jadvali) — ikkala pleyerda seek,
 *   davomiylik va metama'lumot aniq.
 * - Narxi: yuklab olishda bir marta JS'da AES-CBC + demux (3–5 daqiqalik trek ~5–10 MB, bir necha soniya), va ijro
 *   paytida vaqtinchalik shifrsiz nusxa kesh papkasida (`store.openForPlayback`/`release`, ishga tushishda tozalanadi).
 * `rewritePlaylist` — kelajakdagi native resource-loader varianti (lokal HLS + xotiradagi kalit) va testlar uchun.
 */

export interface HlsKey {
  method: 'NONE' | 'AES-128' | string;
  uri: string | null;
  /** 16 bayt; yo'q bo'lsa — segment tartib raqami (EXT-X-MEDIA-SEQUENCE + i). */
  iv: Uint8Array | null;
}
export interface HlsSegment {
  uri: string;
  duration: number;
  seq: number;
  key: HlsKey | null;
}
export type HlsPlaylist =
  | { kind: 'master'; variants: { uri: string; bandwidth: number; codecs: string | null }[] }
  | {
      kind: 'media';
      segments: HlsSegment[];
      endList: boolean;
      targetDuration: number;
      mediaSequence: number;
    };

export class HlsError extends Error {
  constructor(
    public readonly code:
      'PLAYLIST_INVALID' | 'UNSUPPORTED_ENCRYPTION' | 'BYTERANGE_UNSUPPORTED' | 'TS_INVALID',
  ) {
    super(code);
    this.name = 'HlsError';
  }
}

/** `KEY=VALUE,KEY="quoted, value"` atributlari. */
export function parseAttributes(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([A-Z0-9-]+)=("([^"]*)"|[^,]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out[m[1]!] = m[3] ?? m[2]!;
  return out;
}

function parseIv(v: string | undefined): Uint8Array | null {
  if (!v) return null;
  const hex = v.replace(/^0x/i, '');
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new HlsError('PLAYLIST_INVALID');
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/**
 * Nisbiy URI → mutlaq. Imzo (CDN prefiks imzosi `?exp&p&sig`) playlist URL'idan segmentga ko'chiriladi, agar
 * segmentda o'z query'si bo'lmasa — CDN butun papkani bitta imzo bilan ochadi.
 */
export function resolveUri(base: string, ref: string): string {
  const u = new URL(ref, base);
  if (!u.search && !/^[a-z][a-z0-9+.-]*:/i.test(ref)) u.search = new URL(base).search;
  return u.toString();
}

export function parsePlaylist(text: string, baseUrl: string): HlsPlaylist {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines[0] !== '#EXTM3U') throw new HlsError('PLAYLIST_INVALID');
  if (lines.some((l) => l.startsWith('#EXT-X-STREAM-INF'))) {
    const variants: { uri: string; bandwidth: number; codecs: string | null }[] = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]!;
      if (!l.startsWith('#EXT-X-STREAM-INF:')) continue;
      const a = parseAttributes(l.slice('#EXT-X-STREAM-INF:'.length));
      const uri = lines[i + 1];
      if (!uri || uri.startsWith('#')) throw new HlsError('PLAYLIST_INVALID');
      variants.push({
        uri: resolveUri(baseUrl, uri),
        bandwidth: Number(a.BANDWIDTH ?? 0) || 0,
        codecs: a.CODECS ?? null,
      });
    }
    if (!variants.length) throw new HlsError('PLAYLIST_INVALID');
    return { kind: 'master', variants };
  }
  let mediaSequence = 0;
  let targetDuration = 0;
  let endList = false;
  let key: HlsKey | null = null;
  let pendingDuration: number | null = null;
  const segments: HlsSegment[] = [];
  for (const l of lines.slice(1)) {
    if (l.startsWith('#EXT-X-MEDIA-SEQUENCE:')) mediaSequence = Number(l.split(':')[1]) || 0;
    else if (l.startsWith('#EXT-X-TARGETDURATION:')) targetDuration = Number(l.split(':')[1]) || 0;
    else if (l === '#EXT-X-ENDLIST') endList = true;
    else if (l.startsWith('#EXT-X-BYTERANGE')) throw new HlsError('BYTERANGE_UNSUPPORTED');
    else if (l.startsWith('#EXT-X-KEY:')) {
      const a = parseAttributes(l.slice('#EXT-X-KEY:'.length));
      const method = a.METHOD ?? 'NONE';
      if (method !== 'NONE' && method !== 'AES-128') throw new HlsError('UNSUPPORTED_ENCRYPTION');
      key =
        method === 'NONE'
          ? null
          : { method, uri: a.URI ? new URL(a.URI, baseUrl).toString() : null, iv: parseIv(a.IV) };
      if (key && !key.uri) throw new HlsError('PLAYLIST_INVALID');
    } else if (l.startsWith('#EXTINF:')) pendingDuration = parseFloat(l.slice(8)) || 0;
    else if (!l.startsWith('#')) {
      if (pendingDuration === null) throw new HlsError('PLAYLIST_INVALID');
      segments.push({
        uri: resolveUri(baseUrl, l),
        duration: pendingDuration,
        seq: mediaSequence + segments.length,
        key,
      });
      pendingDuration = null;
    }
  }
  if (!segments.length) throw new HlsError('PLAYLIST_INVALID');
  return { kind: 'media', segments, endList, targetDuration, mediaSequence };
}

/** Master playlist'dan variant: so'ralgan maksimal bitreytdan oshmaydigan eng yaxshisi (bo'lmasa — eng kichigi). */
export function pickVariant(
  p: Extract<HlsPlaylist, { kind: 'master' }>,
  maxBandwidth = Infinity,
): string {
  const sorted = [...p.variants].sort((a, b) => b.bandwidth - a.bandwidth);
  return (sorted.find((v) => v.bandwidth <= maxBandwidth) ?? sorted[sorted.length - 1]!).uri;
}

/** Segment IV: aniq berilgan yoki tartib raqami (128-bit big-endian), RFC 8216 §5.2. */
export function segmentIv(s: HlsSegment): Uint8Array {
  if (s.key?.iv) return s.key.iv;
  const iv = new Uint8Array(16);
  let n = s.seq;
  for (let i = 15; i >= 8 && n > 0; i--) {
    iv[i] = n & 0xff;
    n = Math.floor(n / 256);
  }
  return iv;
}

export function decryptSegment(data: Uint8Array, key: Uint8Array, iv: Uint8Array): Uint8Array {
  if (key.length !== 16) throw new HlsError('UNSUPPORTED_ENCRYPTION');
  return cbc(key, iv).decrypt(data);
}

/**
 * Lokal playlist: segment URI'lari `file://` yo'llarga, kalit — xavfsiz lokal URI'ga (masalan native resource
 * loader sxemasi). Boshqa teglar saqlanadi; IV aniq yoziladi (tartib raqami o'zgarmasin).
 */
export function rewritePlaylist(
  p: Extract<HlsPlaylist, { kind: 'media' }>,
  segmentUri: (s: HlsSegment, i: number) => string,
  keyUri: string | null,
): string {
  const out = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${Math.max(p.targetDuration, Math.ceil(Math.max(...p.segments.map((s) => s.duration))))}`,
    `#EXT-X-MEDIA-SEQUENCE:${p.mediaSequence}`,
    '#EXT-X-PLAYLIST-TYPE:VOD',
  ];
  const hex = (b: Uint8Array) =>
    `0x${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}`;
  p.segments.forEach((s, i) => {
    if (s.key && keyUri)
      out.push(
        `#EXT-X-KEY:METHOD=AES-128,URI="${keyUri.replace(/"/g, '%22')}",IV=${hex(segmentIv(s))}`,
      );
    out.push(`#EXTINF:${s.duration.toFixed(3)},`, segmentUri(s, i));
  });
  out.push('#EXT-X-ENDLIST');
  return `${out.join('\n')}\n`;
}

/**
 * MPEG-TS → ADTS AAC: PAT → PMT → AAC oqimi (stream_type 0x0F) PES yuklamalari ketma-ket. Bir nechta segment —
 * har biriga chaqirib `concatBytes`, so'ng `adtsToM4a`.
 */
export function demuxTsToAdts(ts: Uint8Array): Uint8Array {
  const PKT = 188;
  if (ts.length < PKT || ts.length % PKT !== 0 || ts[0] !== 0x47) throw new HlsError('TS_INVALID');
  let pmtPid = -1;
  let audioPid = -1;
  const chunks: Uint8Array[] = [];
  let total = 0;
  let pesStarted = false;
  for (let off = 0; off + PKT <= ts.length; off += PKT) {
    if (ts[off] !== 0x47) throw new HlsError('TS_INVALID');
    const pusi = (ts[off + 1]! & 0x40) !== 0;
    const pid = ((ts[off + 1]! & 0x1f) << 8) | ts[off + 2]!;
    const afc = (ts[off + 3]! >> 4) & 0x3;
    let p = off + 4;
    if (afc === 2) continue; // faqat adaptation field
    if (afc === 3) p += 1 + ts[p]!;
    if (p >= off + PKT) continue;
    if (pid === 0 && pusi) {
      // PAT: pointer_field, so'ng jadval; birinchi dastur PMT PID'i.
      const t = p + 1 + ts[p]!;
      const sectionLen = ((ts[t + 1]! & 0x0f) << 8) | ts[t + 2]!;
      for (let i = t + 8; i + 4 <= t + 3 + sectionLen - 4; i += 4) {
        const program = (ts[i]! << 8) | ts[i + 1]!;
        if (program !== 0) {
          pmtPid = ((ts[i + 2]! & 0x1f) << 8) | ts[i + 3]!;
          break;
        }
      }
    } else if (pid === pmtPid && pusi) {
      const t = p + 1 + ts[p]!;
      const sectionLen = ((ts[t + 1]! & 0x0f) << 8) | ts[t + 2]!;
      const progInfoLen = ((ts[t + 10]! & 0x0f) << 8) | ts[t + 11]!;
      const end = t + 3 + sectionLen - 4;
      for (let i = t + 12 + progInfoLen; i + 5 <= end;) {
        const streamType = ts[i]!;
        const epid = ((ts[i + 1]! & 0x1f) << 8) | ts[i + 2]!;
        const esInfoLen = ((ts[i + 3]! & 0x0f) << 8) | ts[i + 4]!;
        if (streamType === 0x0f && audioPid < 0) audioPid = epid;
        i += 5 + esInfoLen;
      }
    } else if (pid === audioPid && audioPid >= 0) {
      let payload = ts.subarray(p, off + PKT);
      if (pusi) {
        if (payload[0] !== 0 || payload[1] !== 0 || payload[2] !== 1)
          throw new HlsError('TS_INVALID');
        const hdrLen = payload[8]!;
        payload = payload.subarray(9 + hdrLen);
        pesStarted = true;
      } else if (!pesStarted) continue;
      chunks.push(payload);
      total += payload.length;
    }
  }
  if (audioPid < 0 || total === 0) throw new HlsError('TS_INVALID');
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  // ADTS sinxron so'zi (0xFFF).
  if (out[0] !== 0xff || (out[1]! & 0xf0) !== 0xf0) throw new HlsError('TS_INVALID');
  return out;
}

export function concatBytes(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// ADTS → M4A (MP4, bitta audio trek, to'liq sample jadvali — ikkala platformada seek ishlaydi)
// ---------------------------------------------------------------------------

const SAMPLE_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
];

interface AdtsInfo {
  objectType: number;
  freqIndex: number;
  channels: number;
  frames: Uint8Array[];
}

export function parseAdts(b: Uint8Array): AdtsInfo {
  const frames: Uint8Array[] = [];
  let info: Omit<AdtsInfo, 'frames'> | null = null;
  let off = 0;
  while (off + 7 <= b.length) {
    if (b[off] !== 0xff || (b[off + 1]! & 0xf6) !== 0xf0) throw new HlsError('TS_INVALID');
    const protectionAbsent = b[off + 1]! & 0x01;
    const objectType = ((b[off + 2]! >> 6) & 0x03) + 1;
    const freqIndex = (b[off + 2]! >> 2) & 0x0f;
    const channels = ((b[off + 2]! & 0x01) << 2) | (b[off + 3]! >> 6);
    const len = ((b[off + 3]! & 0x03) << 11) | (b[off + 4]! << 3) | (b[off + 5]! >> 5);
    const hdr = protectionAbsent ? 7 : 9;
    if (len <= hdr || off + len > b.length || freqIndex >= SAMPLE_RATES.length)
      throw new HlsError('TS_INVALID');
    info ??= { objectType, freqIndex, channels };
    if (info.freqIndex !== freqIndex || info.channels !== channels)
      throw new HlsError('TS_INVALID');
    frames.push(b.subarray(off + hdr, off + len));
    off += len;
  }
  if (!info || !frames.length || off !== b.length) throw new HlsError('TS_INVALID');
  return { ...info, frames };
}

const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const u16 = (n: number) => [(n >>> 8) & 0xff, n & 0xff];
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
function box(type: string, ...parts: (number[] | Uint8Array)[]): Uint8Array {
  const body = concatBytes(parts.map((p) => (p instanceof Uint8Array ? p : new Uint8Array(p))));
  return concatBytes([new Uint8Array([...u32(body.length + 8), ...ascii(type)]), body]);
}
const fullBox = (
  type: string,
  version: number,
  flags: number,
  ...parts: (number[] | Uint8Array)[]
) => box(type, [version, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff], ...parts);
const MATRIX = [
  ...u32(0x00010000),
  ...u32(0),
  ...u32(0),
  ...u32(0),
  ...u32(0x00010000),
  ...u32(0),
  ...u32(0),
  ...u32(0),
  ...u32(0x40000000),
];

/** ADTS AAC → M4A (`ftyp` + `moov` oldinda + `mdat`). */
export function adtsToM4a(adts: Uint8Array): Uint8Array {
  const { objectType, freqIndex, channels, frames } = parseAdts(adts);
  const rate = SAMPLE_RATES[freqIndex]!;
  const duration = frames.length * 1024;
  const asc = [(objectType << 3) | (freqIndex >> 1), ((freqIndex & 1) << 7) | (channels << 3)];
  const totalBytes = frames.reduce((n, f) => n + f.length, 0);
  const seconds = duration / rate;
  const avgBitrate = Math.round((totalBytes * 8) / Math.max(seconds, 0.001));
  const maxFrame = frames.reduce((m, f) => Math.max(m, f.length), 0);
  const esds = fullBox(
    'esds',
    0,
    0,
    [0x03, 23 + asc.length, ...u16(1), 0x00],
    [
      0x04,
      15 + asc.length,
      0x40,
      0x15,
      (maxFrame >> 16) & 0xff,
      (maxFrame >> 8) & 0xff,
      maxFrame & 0xff,
      ...u32(avgBitrate),
      ...u32(avgBitrate),
    ],
    [0x05, asc.length, ...asc],
    [0x06, 0x01, 0x02],
  );
  const ftyp = box('ftyp', ascii('M4A '), u32(0), ascii('M4A '), ascii('mp42'), ascii('isom'));
  const moovFor = (dataOffset: number) =>
    box(
      'moov',
      fullBox(
        'mvhd',
        0,
        0,
        u32(0),
        u32(0),
        u32(rate),
        u32(duration),
        u32(0x00010000),
        u16(0x0100),
        new Array(10).fill(0),
        MATRIX,
        new Array(24).fill(0),
        u32(2),
      ),
      box(
        'trak',
        fullBox(
          'tkhd',
          0,
          3,
          u32(0),
          u32(0),
          u32(1),
          u32(0),
          u32(duration),
          new Array(8).fill(0),
          u16(0),
          u16(0),
          u16(0x0100),
          u16(0),
          MATRIX,
          u32(0),
          u32(0),
        ),
        box(
          'mdia',
          fullBox('mdhd', 0, 0, u32(0), u32(0), u32(rate), u32(duration), u16(0x55c4), u16(0)),
          fullBox('hdlr', 0, 0, u32(0), ascii('soun'), new Array(12).fill(0), [
            ...ascii('SoundHandler'),
            0,
          ]),
          box(
            'minf',
            fullBox('smhd', 0, 0, u16(0), u16(0)),
            box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1))),
            box(
              'stbl',
              fullBox(
                'stsd',
                0,
                0,
                u32(1),
                box(
                  'mp4a',
                  new Array(6).fill(0),
                  u16(1),
                  new Array(8).fill(0),
                  u16(channels || 2),
                  u16(16),
                  u16(0),
                  u16(0),
                  u32(rate * 65536),
                  esds,
                ),
              ),
              fullBox('stts', 0, 0, u32(1), u32(frames.length), u32(1024)),
              fullBox('stsc', 0, 0, u32(1), u32(1), u32(frames.length), u32(1)),
              fullBox(
                'stsz',
                0,
                0,
                u32(0),
                u32(frames.length),
                concatBytes(frames.map((f) => new Uint8Array(u32(f.length)))),
              ),
              fullBox('stco', 0, 0, u32(1), u32(dataOffset)),
            ),
          ),
        ),
      ),
    );
  const moovSize = moovFor(0).length;
  const mdatHeader = new Uint8Array([...u32(totalBytes + 8), ...ascii('mdat')]);
  return concatBytes([ftyp, moovFor(ftyp.length + moovSize + 8), mdatHeader, ...frames]);
}
