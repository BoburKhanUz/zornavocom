import type {
  AudioQuality,
  ClientDownloadLicense,
  ClientDownloadValidateResult,
} from '@zornavo/shared';
import {
  adtsToM4a,
  concatBytes,
  decryptSegment,
  demuxTsToAdts,
  HlsError,
  parsePlaylist,
  pickVariant,
  segmentIv,
  type HlsPlaylist,
} from '@/lib/offline/hls';
import type { OfflineStore } from '@/lib/offline/store';

/**
 * Offline yuklab olish: server litsenziyasi (`/downloads` kontrakti) + mahalliy AES-GCM ombor.
 * - `download`: `POST /downloads` → qisqa muddatli havola →
 *     - progressiv fayl: baytlar → shifrlab saqlash;
 *     - HLS (API `stream`/`downloads` AES-128 HLS qaytaradi): playlist → (master bo'lsa variant) → kalit (faqat
 *       litsenziya amal qilayotganda, faqat API'ning `/media/keys/<id>` manzilidan va litsenziyadagi `keyIds` ichidan)
 *       → segmentlar → AES-128-CBC ochish → MPEG-TS'dan AAC → M4A (MP4) konteyner → AES-GCM bilan shifrlab saqlash. Kontent kaliti
 *       diskka yozilmaydi; diskda faqat qurilma kaliti (secure store) bilan shifrlangan M4A bor.
 *   Har qanday xatoda serverdagi litsenziya bo'shatiladi (qurilma/trek limiti band qolmasin).
 * - `validate`: onlayn bo'lganda `POST /downloads/validate {ids}` → `valid` yangilanadi, `revoked` (obuna tugagan,
 *   qurilma bloklangan, trek olib tashlangan) fayli bilan o'chiriladi. Litsenziyasi yo'q eski yozuvlar ham o'chiriladi.
 * - `remove`: faylni o'chiradi va serverdagi litsenziyani bo'shatadi (qurilma limiti uchun).
 */
export interface OfflineDownloadsDeps {
  api: {
    request(trackId: string, quality?: AudioQuality): Promise<ClientDownloadLicense>;
    validate(licenseIds: string[]): Promise<ClientDownloadValidateResult>;
    remove(licenseId: string): Promise<unknown>;
  };
  store: Pick<OfflineStore, 'save' | 'remove' | 'list' | 'renewLicense' | 'has' | 'entry'>;
  /** Havoladan baytlarni yuklash (native: fetch → arrayBuffer). */
  fetchBytes(url: string): Promise<Uint8Array>;
  /** HLS playlist matni (berilmasa — `fetchBytes` + UTF-8). */
  fetchText?(url: string): Promise<string>;
  /** Avtorizatsiyali kalit so'rovi (`GET /media/keys/:id`, bearer + qurilma ID). 16 bayt. */
  fetchKey?(keyId: string): Promise<Uint8Array>;
  now?: () => number;
  /** Bir vaqtda yuklanadigan segmentlar. */
  concurrency?: number;
}

export type DownloadErrorCode =
  | 'NO_URL'
  | 'NOT_ACTIVE'
  | 'FETCH_FAILED'
  | 'UNSUPPORTED_FORMAT'
  | 'LICENSE_EXPIRED'
  | 'PLAYLIST_INVALID'
  | 'KEY_NOT_ALLOWED'
  | 'KEY_FAILED'
  | 'DECRYPT_FAILED';

export class DownloadError extends Error {
  constructor(public readonly code: DownloadErrorCode) {
    super(code);
    this.name = 'DownloadError';
  }
}

/** Yuklab olish holatlari (UI progress va testlar uchun). */
export type DownloadPhase =
  'licensing' | 'playlist' | 'key' | 'segments' | 'packaging' | 'saving' | 'done' | 'failed';
export interface DownloadProgress {
  phase: DownloadPhase;
  /** `segments` bosqichida: yuklangan / jami. */
  done?: number;
  total?: number;
  error?: DownloadErrorCode;
}

const isHls = (url: string) => /\.m3u8(\?|#|$)/i.test(url);
const KEY_PATH = /\/media\/keys\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * Playlist'dagi kalit URI'sidan kalit ID'si: yo'l `/media/keys/<uuid>` bilan tugashi va ID litsenziyadagi `keyIds`
 * ichida bo'lishi shart. Kalit hech qachon playlist URI'sidan olinmaydi — faqat ID bo'yicha ilovaning o'z API'sidan
 * (`fetchKey`), shuning uchun soxta playlist tokenni begona hostga yubora olmaydi.
 */
export function trustedKeyId(keyUri: string, allowed: readonly string[]): string | null {
  let u: URL;
  try {
    u = new URL(keyUri);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const m = KEY_PATH.exec(u.pathname);
  if (!m) return null;
  const id = m[1]!.toLowerCase();
  return allowed.some((k) => k.toLowerCase() === id) ? id : null;
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, i: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export function createOfflineDownloads(deps: OfflineDownloadsDeps) {
  const now = deps.now ?? Date.now;
  const fetchText =
    deps.fetchText ?? (async (url: string) => new TextDecoder().decode(await deps.fetchBytes(url)));
  const fetchOr = async <T>(p: Promise<T>, code: DownloadErrorCode): Promise<T> => {
    try {
      return await p;
    } catch (e) {
      if (e instanceof DownloadError) throw e;
      throw new DownloadError(code);
    }
  };

  /** HLS → M4A baytlari. Kontent kaliti faqat xotirada. */
  async function downloadHls(
    lic: ClientDownloadLicense,
    url: string,
    onProgress: (p: DownloadProgress) => void,
  ): Promise<Uint8Array> {
    if (!deps.fetchKey) throw new DownloadError('UNSUPPORTED_FORMAT');
    onProgress({ phase: 'playlist' });
    let playlist: HlsPlaylist;
    let playlistUrl = url;
    try {
      playlist = parsePlaylist(await fetchOr(fetchText(playlistUrl), 'FETCH_FAILED'), playlistUrl);
      if (playlist.kind === 'master') {
        playlistUrl = pickVariant(playlist);
        playlist = parsePlaylist(
          await fetchOr(fetchText(playlistUrl), 'FETCH_FAILED'),
          playlistUrl,
        );
      }
    } catch (e) {
      if (e instanceof DownloadError) throw e;
      throw new DownloadError(
        e instanceof HlsError && e.code === 'UNSUPPORTED_ENCRYPTION'
          ? 'UNSUPPORTED_FORMAT'
          : 'PLAYLIST_INVALID',
      );
    }
    if (playlist.kind !== 'media' || !playlist.endList) throw new DownloadError('PLAYLIST_INVALID');
    const segments = playlist.segments;

    // Kalitlar: litsenziya hali amal qilayotgan bo'lsagina (muddati o'tgan/bekor qilingan — kalit so'ralmaydi).
    const keyUris = [
      ...new Set(segments.map((s) => s.key?.uri).filter((u): u is string => Boolean(u))),
    ];
    const keys = new Map<string, Uint8Array>();
    if (keyUris.length) {
      onProgress({ phase: 'key' });
      if (Date.parse(lic.licenseExpiresAt) <= now() || lic.status !== 'active')
        throw new DownloadError('LICENSE_EXPIRED');
      for (const uri of keyUris) {
        const keyId = trustedKeyId(uri, lic.keyIds);
        if (!keyId) throw new DownloadError('KEY_NOT_ALLOWED');
        const k = await fetchOr(deps.fetchKey(keyId), 'KEY_FAILED');
        if (k.length !== 16) throw new DownloadError('KEY_FAILED');
        keys.set(uri, k);
      }
    }

    let done = 0;
    onProgress({ phase: 'segments', done, total: segments.length });
    const parts = await mapLimit(segments, deps.concurrency ?? 4, async (s) => {
      const raw = await fetchOr(deps.fetchBytes(s.uri), 'FETCH_FAILED');
      let plain = raw;
      if (s.key?.uri) {
        try {
          plain = decryptSegment(raw, keys.get(s.key.uri)!, segmentIv(s));
        } catch {
          throw new DownloadError('DECRYPT_FAILED');
        }
      }
      onProgress({ phase: 'segments', done: ++done, total: segments.length });
      return plain;
    });
    onProgress({ phase: 'packaging' });
    try {
      return adtsToM4a(concatBytes(parts.map((p) => demuxTsToAdts(p))));
    } catch {
      throw new DownloadError('DECRYPT_FAILED');
    }
  }

  return {
    async download(
      trackId: string,
      quality?: AudioQuality,
      onProgress: (p: DownloadProgress) => void = () => undefined,
    ) {
      onProgress({ phase: 'licensing' });
      const lic = await deps.api.request(trackId, quality);
      try {
        if (lic.status !== 'active' && lic.status !== 'pending')
          throw new DownloadError('NOT_ACTIVE');
        if (!lic.url) throw new DownloadError('NO_URL');
        let bytes: Uint8Array;
        if (isHls(lic.url)) {
          bytes = await downloadHls(lic, lic.url, onProgress);
        } else {
          onProgress({ phase: 'segments', done: 0, total: 1 });
          bytes = await fetchOr(deps.fetchBytes(lic.url), 'FETCH_FAILED');
          onProgress({ phase: 'segments', done: 1, total: 1 });
        }
        onProgress({ phase: 'saving' });
        const entry = await deps.store.save(trackId, bytes, {
          id: lic.id,
          expiresAt: Date.parse(lic.licenseExpiresAt),
        });
        onProgress({ phase: 'done' });
        return entry;
      } catch (e) {
        const code: DownloadErrorCode = e instanceof DownloadError ? e.code : 'FETCH_FAILED';
        onProgress({ phase: 'failed', error: code });
        // Litsenziya band qolmasin (qurilmadagi treklar limiti).
        await deps.api.remove(lic.id).catch(() => undefined);
        throw e instanceof DownloadError ? e : new DownloadError(code);
      }
    },

    async validate(): Promise<{ renewed: string[]; removed: string[] }> {
      const entries = deps.store
        .list()
        .map((trackId) => ({ trackId, licenseId: deps.store.entry(trackId)?.licenseId }));
      const renewed: string[] = [];
      const removed: string[] = [];
      const withLicense = entries.filter((e): e is { trackId: string; licenseId: string } =>
        Boolean(e.licenseId),
      );
      for (const e of entries) {
        if (!e.licenseId) {
          deps.store.remove(e.trackId);
          removed.push(e.trackId);
        }
      }
      if (!withLicense.length) return { renewed, removed };
      const result = await deps.api.validate(withLicense.map((e) => e.licenseId));
      const valid = new Map(result.valid.map((v) => [v.id, v.licenseExpiresAt]));
      for (const e of withLicense) {
        const until = valid.get(e.licenseId);
        if (until) {
          await deps.store.renewLicense(e.trackId, Date.parse(until));
          renewed.push(e.trackId);
        } else {
          // `revoked` ro'yxatida yoki javobda umuman yo'q — fayl qurilmada qolmaydi.
          deps.store.remove(e.trackId);
          removed.push(e.trackId);
        }
      }
      return { renewed, removed };
    },

    async remove(trackId: string) {
      const licenseId = deps.store.entry(trackId)?.licenseId;
      deps.store.remove(trackId);
      if (licenseId) await deps.api.remove(licenseId).catch(() => undefined);
    },
  };
}
