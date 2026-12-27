import { randomBytes } from 'crypto';
import {
  createInstallKeyProvider,
  decryptBytes,
  encryptBytes,
  OFFLINE_KEY_NAME,
} from '@/lib/offline/crypto';
import { createOfflineStore, type OfflineFs } from '@/lib/offline/store';

const random = (n: number) => new Uint8Array(randomBytes(n));
const ID = 'a3000000-0000-4000-8000-000000000001';

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    m,
    get: async (k: string) => m.get(k) ?? null,
    set: async (k: string, v: string) => void m.set(k, v),
  };
}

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

describe('offline crypto', () => {
  it('creates one 256-bit key per install and reuses it', async () => {
    const storage = memoryStorage();
    const k1 = await createInstallKeyProvider(storage, random).getKey();
    const k2 = await createInstallKeyProvider(storage, random).getKey();
    expect(k1).toHaveLength(32);
    expect(Buffer.from(k1)).toEqual(Buffer.from(k2));
    expect(storage.m.has(OFFLINE_KEY_NAME)).toBe(true);
  });

  it('round-trips data and never stores plaintext', () => {
    const key = random(32);
    const plain = new TextEncoder().encode('ID3 audio bytes '.repeat(100));
    const blob = encryptBytes(key, plain, ID, random);
    expect(Buffer.from(blob).includes(Buffer.from('ID3 audio'))).toBe(false);
    expect(Buffer.from(decryptBytes(key, blob, ID))).toEqual(Buffer.from(plain));
  });

  it('fails with a different key, a different track id or a tampered file', () => {
    const key = random(32);
    const blob = encryptBytes(key, new Uint8Array([1, 2, 3, 4]), ID, random);
    expect(() => decryptBytes(random(32), blob, ID)).toThrow();
    expect(() => decryptBytes(key, blob, 'a3000000-0000-4000-8000-000000000002')).toThrow();
    const tampered = new Uint8Array(blob);
    tampered[tampered.length - 1]! ^= 1;
    expect(() => decryptBytes(key, tampered, ID)).toThrow();
  });
});

describe('offline store', () => {
  function makeStore(now = () => 0) {
    const fs = memoryFs();
    const store = createOfflineStore({
      fs,
      keys: createInstallKeyProvider(memoryStorage(), random),
      random,
      now,
      licenseTtlMs: 1000,
    });
    return { fs, store };
  }

  it('saves encrypted, lists, opens for playback and cleans up temp files', async () => {
    const { fs, store } = makeStore();
    const plain = new Uint8Array([9, 8, 7, 6, 5]);
    await store.save(ID, plain);
    expect(store.has(ID)).toBe(true);
    expect(store.list()).toEqual([ID]);
    expect(Buffer.from(fs.files.get(`offline/${ID}.zdl`)!)).not.toEqual(Buffer.from(plain));
    const uri = await store.openForPlayback(ID);
    expect(uri).toContain('offline-tmp');
    expect(uri).not.toContain(ID);
    store.release(ID);
    expect([...fs.files.keys()].some((k) => k.startsWith('offline-tmp'))).toBe(false);
    store.remove(ID);
    expect(store.has(ID)).toBe(false);
  });

  it('refuses playback after the license expires until renewed', async () => {
    let t = 0;
    const { store } = makeStore(() => t);
    await store.save(ID, new Uint8Array([1]));
    t = 2000;
    await expect(store.openForPlayback(ID)).rejects.toThrow('OFFLINE_LICENSE_EXPIRED');
    await store.renewLicense(ID);
    await expect(store.openForPlayback(ID)).resolves.toContain('offline-tmp/');
  });

  it('rejects unsafe track ids (path traversal)', async () => {
    const { store } = makeStore();
    await expect(store.save('../../etc/passwd', new Uint8Array([1]))).rejects.toThrow(
      'INVALID_TRACK_ID',
    );
  });
});
