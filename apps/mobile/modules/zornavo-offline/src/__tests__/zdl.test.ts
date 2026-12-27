import { randomBytes } from 'crypto';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { buildVectors, type ZdlVectors } from '../../test-vectors/build';
import {
  decryptRange,
  decryptZdl2,
  encryptZdl2,
  encryptedLength,
  isZdl2,
  parseHeader,
  parseRange,
  ZdlError,
} from '../zdl';

const VECTORS = join(__dirname, '../../test-vectors/zdl2-vectors.json');
const fromHex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return e instanceof ZdlError ? e.code : 'OTHER';
  }
  return 'OK';
};

describe('ZDL2 test vectors (shared with Kotlin/Swift)', () => {
  const built = buildVectors();

  it('committed zdl2-vectors.json matches the generator', () => {
    if (process.env.ZDL_WRITE_VECTORS === '1' || !existsSync(VECTORS))
      writeFileSync(VECTORS, `${JSON.stringify(built, null, 2)}\n`);
    const committed = JSON.parse(readFileSync(VECTORS, 'utf8')) as ZdlVectors;
    expect(committed).toEqual(JSON.parse(JSON.stringify(built)));
  });

  const v: ZdlVectors = JSON.parse(JSON.stringify(built));
  const key = fromHex(v.keyHex);

  it.each(v.vectors.map((x) => [x.name, x] as const))(
    '%s: full decrypt + every range',
    (_n, vec) => {
      const file = fromHex(vec.fileHex);
      expect(file.length).toBe(encryptedLength(vec.plaintextHex.length / 2, vec.chunkSize));
      expect(hex(decryptZdl2(key, file, vec.trackId))).toBe(vec.plaintextHex);
      for (const r of vec.ranges) {
        if (r.status === 416 || (r.status === 200 && vec.plaintextHex.length === 0)) continue;
        expect(hex(decryptRange(key, file, vec.trackId, r.start!, r.end!))).toBe(r.bodyHex);
      }
    },
  );

  it.each(v.negative.map((x) => [x.name, x] as const))('negative: %s', (_n, neg) => {
    const base = v.vectors.find((x) => x.name === neg.base)!;
    let file = fromHex(base.fileHex);
    let trackId = base.trackId;
    let k = key;
    if (neg.mutation === 'flipByte') file[neg.offset!]! ^= 0x01;
    if (neg.mutation === 'truncate') file = file.slice(0, neg.offset);
    if (neg.mutation === 'wrongTrackId') trackId = 'a3000000-0000-4000-8000-0000000000ff';
    if (neg.mutation === 'wrongKey') k = Uint8Array.from(key, (b, i) => (i === 0 ? b ^ 0xff : b));
    if (neg.mutation === 'badMagic') file[0] = 0x01;
    const plain = fromHex(base.plaintextHex);
    if (neg.okRange)
      expect(hex(decryptRange(k, file, trackId, neg.okRange[0], neg.okRange[1]))).toBe(
        hex(plain.subarray(neg.okRange[0], neg.okRange[1] + 1)),
      );
    expect(code(() => decryptRange(k, file, trackId, neg.failRange[0], neg.failRange[1]))).toBe(
      neg.error,
    );
  });

  it('range header parsing', () => {
    for (const r of v.rangeParse) expect(parseRange(r.header, r.total)).toEqual(r.expect);
    expect(parseRange('bytes=-10', 100)).toEqual({ kind: 'partial', start: 90, end: 99 });
    expect(parseRange('bytes=100-', 100)).toEqual({ kind: 'unsatisfiable' });
    expect(parseRange('bytes=0-1,5-6', 100)).toEqual({ kind: 'full' });
  });
});

describe('ZDL2 properties', () => {
  const key = new Uint8Array(randomBytes(32));
  const id = 'a3000000-0000-4000-8000-000000000009';

  it('round-trips random sizes with the default 64 KiB chunk and random range reads', () => {
    for (const size of [1, 65535, 65536, 65537, 200_000]) {
      const plain = new Uint8Array(randomBytes(size));
      const file = encryptZdl2(key, plain, id, new Uint8Array(randomBytes(8)));
      expect(isZdl2(file)).toBe(true);
      expect(parseHeader(file).plainLength).toBe(size);
      // Ochiq matn shifrlangan faylda ko'rinmaydi. 1 baytli namuna tasodifan istalgan joyda uchraydi — faqat ≥ 16 bayt.
      if (size >= 16)
        expect(Buffer.from(file).includes(Buffer.from(plain.subarray(0, 32)))).toBe(false);
      for (let i = 0; i < 20; i++) {
        const a = Math.floor(Math.random() * size);
        const b = a + Math.floor(Math.random() * (size - a));
        expect(Buffer.from(decryptRange(key, file, id, a, b))).toEqual(
          Buffer.from(plain.subarray(a, b + 1)),
        );
      }
    }
  });

  it('rejects chunk swapping (chunk index is authenticated)', () => {
    const plain = new Uint8Array(randomBytes(64));
    const file = encryptZdl2(key, plain, id, new Uint8Array(8), 16);
    const swapped = new Uint8Array(file);
    swapped.set(file.subarray(32, 64), 64);
    swapped.set(file.subarray(64, 96), 32);
    expect(code(() => decryptRange(key, swapped, id, 0, 0))).toBe('ZDL_AUTH');
  });

  it('rejects out-of-range reads and invalid chunk sizes', () => {
    const file = encryptZdl2(key, new Uint8Array(10), id, new Uint8Array(8), 16);
    expect(code(() => decryptRange(key, file, id, 5, 10))).toBe('ZDL_RANGE');
    expect(code(() => encryptZdl2(key, new Uint8Array(1), id, new Uint8Array(8), 8))).toBe(
      'ZDL_FORMAT',
    );
    expect(
      code(() => encryptZdl2(key.subarray(0, 16), new Uint8Array(1), id, new Uint8Array(8))),
    ).toBe('ZDL_FORMAT');
  });
});
