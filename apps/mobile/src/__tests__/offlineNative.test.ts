import { randomBytes } from 'crypto';
import {
  createNativeOfflineDecryptor,
  type NativeOfflineDecryptor,
} from '../../modules/zornavo-offline';
import { decryptRange, isZdl2, parseHeader } from '../../modules/zornavo-offline/src/zdl';
import { createInstallKeyProvider, encryptBytes } from '@/lib/offline/crypto';
import { createOfflineStore, type OfflineFs } from '@/lib/offline/store';
import { parseRecheckDays, scheduleOfflineRecheck } from '@/features/offlineLicense';

const random = (n: number) => new Uint8Array(randomBytes(n));
const ID = 'a3000000-0000-4000-8000-000000000001';
const DAY = 24 * 3600_000;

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
    uri: (p) => `file:///data/${p}`,
  };
}

/**
 * Native loopback serverining JS dublyori: `register` faylni (ZDL2) xuddi native kabi tekshiradi va URL qaytaradi;
 * `serve(url, start, end)` — server Range javobini JS etaloni bilan beradi (native kod shu vektorlardan o'tadi).
 */
function fakeNative(fs: ReturnType<typeof memoryFs>, now: () => number) {
  const handles = new Map<
    string,
    { path: string; trackId: string; key: Uint8Array; exp: number }
  >();
  let n = 0;
  const dec: NativeOfflineDecryptor & {
    handles: typeof handles;
    serve(url: string, a: number, b: number): Uint8Array | 410 | 404;
  } = {
    handles,
    async register(fileUri, trackId, key, exp) {
      const path = fileUri.replace('file:///data/', '');
      const blob = fs.files.get(path)!;
      if (!isZdl2(blob)) throw new Error('ERR_ZDL_FORMAT');
      decryptRange(key, blob, trackId, 0, 0);
      const url = `http://127.0.0.1:5555/tok/h${++n}`;
      handles.set(url, { path, trackId, key: new Uint8Array(key), exp });
      return url;
    },
    unregister: (url) => void handles.delete(url),
    unregisterAll: () => handles.clear(),
    serve(url, a, b) {
      const h = handles.get(url);
      if (!h) return 404;
      if (now() >= h.exp) return 410;
      return decryptRange(h.key, fs.files.get(h.path)!, h.trackId, a, b);
    },
  };
  return dec;
}

function setup(opts: { recheckDays?: number; t?: { v: number } } = {}) {
  const fs = memoryFs();
  const t = opts.t ?? { v: 1_000_000 };
  const storage = new Map<string, string>();
  const keys = createInstallKeyProvider(
    { get: async (k) => storage.get(k) ?? null, set: async (k, v) => void storage.set(k, v) },
    random,
  );
  const native = fakeNative(fs, () => t.v);
  const store = createOfflineStore({
    fs,
    keys,
    random,
    now: () => t.v,
    licenseTtlMs: 30 * DAY,
    recheckMs: () => (opts.recheckDays ?? 7) * DAY,
    native,
    chunkSize: 1024,
  });
  return { fs, t, keys, native, store };
}

describe('offline: native decryption (no plaintext on disk)', () => {
  it('saves ZDL2 and plays through the native loopback URL without writing any temp file', async () => {
    const { fs, store, native } = setup();
    const plain = new Uint8Array(randomBytes(5000));
    await store.save(ID, plain);
    const blob = fs.files.get(`offline/${ID}.zdl`)!;
    expect(isZdl2(blob)).toBe(true);
    expect(parseHeader(blob).plainLength).toBe(5000);
    expect(store.usesNativeDecryption()).toBe(true);

    const url = await store.openForPlayback(ID);
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\//);
    expect([...fs.files.keys()].some((k) => k.startsWith('offline-tmp'))).toBe(false);
    // Server Range javobi = ochiq matn bo'lagi (seek).
    expect(Buffer.from(native.serve(url, 1000, 3999) as Uint8Array)).toEqual(
      Buffer.from(plain.subarray(1000, 4000)),
    );
    // Shu trek qayta so'ralsa — o'sha URL (yangi handle ochilmaydi).
    expect(await store.openForPlayback(ID)).toBe(url);
    expect(store.tempTrackOf(url)).toBe(ID);

    store.release(ID);
    expect(native.serve(url, 0, 0)).toBe(404);
    expect(native.handles.size).toBe(0);
  });

  it('passes the effective expiry to native: the server stops serving when the re-check window closes', async () => {
    const t = { v: 1_000_000 };
    const { store, native } = setup({ recheckDays: 2, t });
    await store.save(ID, new Uint8Array(100), { id: 'lic-1', expiresAt: t.v + 30 * DAY });
    const url = await store.openForPlayback(ID);
    t.v += 2 * DAY - 1;
    expect(native.serve(url, 0, 9)).toBeInstanceOf(Uint8Array);
    t.v += 1;
    expect(native.serve(url, 0, 9)).toBe(410);
  });

  it('migrates a legacy v1 file to ZDL2 on first native playback', async () => {
    const { fs, store, keys } = setup();
    const plain = new Uint8Array(randomBytes(3000));
    await store.save(ID, new Uint8Array(1));
    // v1 fayl va formatsiz manifest yozuvi (W21 davridagi yuklab olish).
    fs.files.set(`offline/${ID}.zdl`, encryptBytes(await keys.getKey(), plain, ID, random));
    const entry = store.entry(ID)!;
    const { format: _f, ...legacy } = entry;
    fs.files.set('offline/manifest.json', new TextEncoder().encode(JSON.stringify([legacy])));
    const fresh = createOfflineStore({
      fs,
      keys,
      random,
      now: () => 1_000_000,
      native: fakeNative(fs, () => 0),
      chunkSize: 1024,
    });
    await fresh.hydrate();
    expect(fresh.entry(ID)?.format).toBeUndefined();
    await fresh.openForPlayback(ID);
    expect(isZdl2(fs.files.get(`offline/${ID}.zdl`)!)).toBe(true);
    expect(fresh.entry(ID)?.format).toBe(2);
    expect(Buffer.from(await fresh.read(ID))).toEqual(Buffer.from(plain));
  });

  it('JS fallback (no native module) still reads ZDL2 through the hardened temp copy', async () => {
    const fs = memoryFs();
    const storage = new Map<string, string>();
    const keys = createInstallKeyProvider(
      { get: async (k) => storage.get(k) ?? null, set: async (k, v) => void storage.set(k, v) },
      random,
    );
    const store = createOfflineStore({ fs, keys, random, native: null, chunkSize: 16 });
    const plain = new Uint8Array(randomBytes(100));
    await store.save(ID, plain);
    const uri = await store.openForPlayback(ID);
    expect(uri).toContain('offline-tmp/');
    const tmp = [...fs.files.keys()].find((k) => k.startsWith('offline-tmp/'))!;
    expect(Buffer.from(fs.files.get(tmp)!)).toEqual(Buffer.from(plain));
    store.releaseAll();
    expect([...fs.files.keys()].some((k) => k.startsWith('offline-tmp'))).toBe(false);
  });

  it('releaseAll closes every native handle (logout / background pause)', async () => {
    const { store, native } = setup();
    await store.save(ID, new Uint8Array(10));
    const id2 = 'a3000000-0000-4000-8000-000000000002';
    await store.save(id2, new Uint8Array(10));
    await store.openForPlayback(ID);
    await store.openForPlayback(id2);
    expect(native.handles.size).toBe(2);
    store.releaseAllExcept([id2]);
    expect(native.handles.size).toBe(1);
    store.releaseAll();
    expect(native.handles.size).toBe(0);
    expect(store.isOpen(id2)).toBe(false);
  });
});

describe('offline license: expiry, re-check window, clock rollback', () => {
  it('requires an online re-check after N days even if the server license is still valid', async () => {
    const t = { v: 1_000_000 };
    const { store } = setup({ recheckDays: 3, t });
    await store.save(ID, new Uint8Array(1), { id: 'lic', expiresAt: t.v + 30 * DAY });
    expect(store.licenseState(ID)).toBe('valid');
    expect(store.validationDue()).toBe(false);
    t.v += 1.5 * DAY;
    expect(store.validationDue()).toBe(true);
    t.v += 1.5 * DAY;
    expect(store.licenseState(ID)).toBe('recheck_required');
    await expect(store.openForPlayback(ID)).rejects.toThrow('OFFLINE_RECHECK_REQUIRED');
    await store.renewLicense(ID, t.v + 30 * DAY);
    expect(store.licenseState(ID)).toBe('valid');
    await expect(store.openForPlayback(ID)).resolves.toMatch(/^http:/);
  });

  it('server expiry wins over the re-check window', async () => {
    const t = { v: 1_000_000 };
    const { store } = setup({ recheckDays: 30, t });
    await store.save(ID, new Uint8Array(1), { id: 'lic', expiresAt: t.v + DAY });
    t.v += DAY;
    expect(store.licenseState(ID)).toBe('expired');
    await expect(store.openForPlayback(ID)).rejects.toThrow('OFFLINE_LICENSE_EXPIRED');
  });

  it('detects the device clock being turned back and persists the high-water mark', async () => {
    const t = { v: 10 * DAY };
    const { store, fs, keys } = setup({ t });
    await store.save(ID, new Uint8Array(1), { id: 'lic', expiresAt: t.v + 30 * DAY });
    t.v += 5 * DAY;
    expect(store.licenseState(ID)).toBe('valid');
    await store.renewLicense(ID, t.v + 30 * DAY);
    t.v -= 3 * DAY;
    expect(store.licenseState(ID)).toBe('clock_rollback');
    await expect(store.openForPlayback(ID)).rejects.toThrow('OFFLINE_RECHECK_REQUIRED');
    // Ilova qayta ochilsa ham (manifestdan) aniqlanadi.
    const again = createOfflineStore({ fs, keys, random, now: () => t.v, native: null });
    await again.hydrate();
    expect(again.licenseState(ID)).toBe('clock_rollback');
    // Kichik tuzatishlar (NTP, < 10 daqiqa) e'tiborsiz.
    t.v += 3 * DAY - 5 * 60_000;
    expect(again.licenseState(ID)).toBe('valid');
  });

  it('parses offline_recheck_days from public settings with sane bounds', () => {
    expect(parseRecheckDays({})).toBe(7);
    expect(parseRecheckDays({ offline_recheck_days: 3 })).toBe(3);
    expect(parseRecheckDays({ offline_recheck_days: 0 })).toBe(1);
    expect(parseRecheckDays({ offline_recheck_days: 500 })).toBe(90);
    expect(parseRecheckDays({ offline_recheck_days: '5' })).toBe(7);
    expect(parseRecheckDays(null)).toBe(7);
  });

  it('re-check scheduler runs on foreground / reconnect only when due, throttled', async () => {
    let appL: (s: string) => void = () => undefined;
    let netL: (s: { isConnected: boolean | null }) => void = () => undefined;
    let due = false;
    let now = 0;
    const validate = jest.fn(async () => undefined);
    const off = scheduleOfflineRecheck({
      isDue: () => due,
      validate,
      now: () => now,
      appState: { addEventListener: (_t, l) => ((appL = l), { remove: () => undefined }) },
      netInfo: { addEventListener: (l) => ((netL = l), () => undefined) },
    });
    appL('active');
    expect(validate).not.toHaveBeenCalled();
    due = true;
    appL('active');
    expect(validate).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    appL('active');
    expect(validate).toHaveBeenCalledTimes(1); // throttled
    now = 120_000;
    netL({ isConnected: false });
    netL({ isConnected: true });
    expect(validate).toHaveBeenCalledTimes(2);
    off();
  });
});

describe('native wrapper', () => {
  it('is null without the native module (Expo Go / web / jest) and on a format mismatch', () => {
    expect(createNativeOfflineDecryptor(null)).toBeNull();
    expect(createNativeOfflineDecryptor({ formatVersion: 1 } as never)).toBeNull();
  });

  it('passes the key as base64 and forwards calls', async () => {
    const mod = {
      formatVersion: 2,
      register: jest.fn(async () => 'http://127.0.0.1:1/t/h'),
      unregister: jest.fn(),
      unregisterAll: jest.fn(),
      stop: jest.fn(),
      isRunning: () => true,
    };
    const d = createNativeOfflineDecryptor(mod)!;
    await expect(d.register('file:///x.zdl', ID, new Uint8Array([1, 2, 3, 250]), 42)).resolves.toBe(
      'http://127.0.0.1:1/t/h',
    );
    expect(mod.register).toHaveBeenCalledWith('file:///x.zdl', ID, 'AQID+g==', 42);
    d.unregister('u');
    d.unregisterAll();
    expect(mod.unregister).toHaveBeenCalledWith('u');
    expect(mod.unregisterAll).toHaveBeenCalled();
  });
});
