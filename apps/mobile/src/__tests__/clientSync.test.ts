import {
  CLIENT_ENDPOINTS,
  clientDownloadLicenseSchema,
  clientDownloadValidateResultSchema,
  clientListOf,
  clientPlaylistDetailSchema,
  clientPlaylistSummarySchema,
  sessionSchema,
  type ClientDownloadLicense,
  type ClientPlaylistDetail,
  type ClientPlaylistSummary,
} from '@zornavo/shared';
import { randomBytes } from 'crypto';
import { z } from 'zod';
import { createApiClient, parseRefreshTokens, type TransportRequest } from '@/api/client';
import { createMockServer } from '@/api/mock/server';
import { TRACKS } from '@/api/mock/data';
import { createMemoryTokenStore } from '@/auth/tokenStore';
import { createOfflineDownloads, DownloadError } from '@/features/offlineDownloads';
import { syncPlaylists, type PlaylistSyncDeps } from '@/features/playlistSync';
import { createPushRegistration } from '@/features/pushRegistration';
import { createInstallKeyProvider } from '@/lib/offline/crypto';
import { createOfflineStore, type OfflineFs } from '@/lib/offline/store';

const T1 = TRACKS[0]!.id;
const T2 = TRACKS[1]!.id;
const T3 = TRACKS[2]!.id;

describe('API kontrakti (bearer AuthResult)', () => {
  it("refresh javobini AuthResult.tokens dan o'qiydi; eski tekis shakl ham qabul qilinadi", () => {
    const tokens = { accessToken: 'a', refreshToken: 'r', expiresIn: 900 };
    const user = {
      id: '00000000-0000-4000-8000-000000000001',
      displayName: 'A',
      avatarUrl: null,
      phone: null,
      email: null,
      locale: 'uz-Latn',
      roles: ['listener'],
      hideExplicit: false,
      createdAt: new Date(0).toISOString(),
    };
    expect(parseRefreshTokens({ user, tokens, transport: 'bearer', mfaRequired: false })).toEqual(
      tokens,
    );
    expect(parseRefreshTokens(tokens)).toEqual(tokens);
    expect(() => parseRefreshTokens({ user, transport: 'cookie', mfaRequired: false })).toThrow();
  });

  it("har so'rovga X-Device-Id qo'shiladi (refresh ham)", async () => {
    const seen: TransportRequest[] = [];
    const server = createMockServer();
    const tokens = createMemoryTokenStore();
    const client = createApiClient({
      transport: async (req) => {
        seen.push(req);
        return server.transport(req);
      },
      tokenStore: tokens,
      defaultHeaders: async () => ({ 'X-Device-Id': 'install-1234' }),
    });
    const login = await client.post(
      CLIENT_ENDPOINTS.auth.emailLogin,
      { email: 'demo@zornavo.com', password: 'zornavo123' },
      { auth: 'none', schema: z.any() },
    );
    await client.setTokens(login.tokens);
    server.expireAccessTokens();
    await client.get(CLIENT_ENDPOINTS.me, { auth: 'required', schema: z.any() });
    expect(seen.map((r) => r.path)).toEqual(['/auth/email/login', '/me', '/auth/refresh', '/me']);
    expect(seen.every((r) => r.headers['X-Device-Id'] === 'install-1234')).toBe(true);
  });
});

function authedMock() {
  const server = createMockServer();
  const client = createApiClient({
    transport: server.transport,
    tokenStore: createMemoryTokenStore(),
  });
  const login = async () => {
    const r = await client.post<{
      tokens: { accessToken: string; refreshToken: string; expiresIn: number };
    }>(
      CLIENT_ENDPOINTS.auth.emailLogin,
      { email: 'demo@zornavo.com', password: 'zornavo123' },
      { auth: 'none', schema: z.any() },
    );
    await client.setTokens(r.tokens);
  };
  return { server, client, login };
}

describe("mock server: yangi yo'llar (CLIENT_ENDPOINTS bilan bir xil)", () => {
  it('sessiyalar, hamma joydan chiqish', async () => {
    const { client, login } = authedMock();
    await login();
    const list = await client.get(CLIENT_ENDPOINTS.auth.sessions, {
      auth: 'required',
      schema: z.array(sessionSchema),
    });
    expect(list.filter((s) => s.current)).toHaveLength(1);
    await client.post(
      CLIENT_ENDPOINTS.auth.logoutAll,
      {},
      { auth: 'required', schema: z.object({ revoked: z.number() }) },
    );
    // Server barcha tokenlarni bekor qildi — refresh ham ishlamaydi.
    await expect(client.get(CLIENT_ENDPOINTS.me, { auth: 'required' })).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it('layk, pleylist va yuklab olish litsenziyasi', async () => {
    const { client, login } = authedMock();
    await login();
    await client.request('PUT', CLIENT_ENDPOINTS.likedTrack(T3), { auth: 'required' });
    const liked = await client.get(CLIENT_ENDPOINTS.likedTracks, {
      auth: 'required',
      schema: clientListOf(z.object({ id: z.string() })),
    });
    expect(liked.map((t) => t.id)).toContain(T3);

    const pl = await client.post(
      CLIENT_ENDPOINTS.myPlaylists,
      { title: 'Yoʻl' },
      { auth: 'required', schema: clientPlaylistSummarySchema },
    );
    await client.post(
      CLIENT_ENDPOINTS.playlistTracks(pl.id),
      { trackIds: [T1, T2] },
      { auth: 'required' },
    );
    const detail = await client.get(CLIENT_ENDPOINTS.playlist(pl.id), {
      auth: 'required',
      schema: clientPlaylistDetailSchema,
    });
    expect(detail.tracks.map((t) => t.id)).toEqual([T1, T2]);

    const lic = await client.post(
      CLIENT_ENDPOINTS.downloads,
      { trackId: T1 },
      { auth: 'required', schema: clientDownloadLicenseSchema },
    );
    expect(lic).toMatchObject({ trackId: T1, status: 'active' });
    expect(lic.url).toBeTruthy();
    const other = '00000000-0000-4000-8000-0000000000ff';
    const v = await client.post(
      CLIENT_ENDPOINTS.downloadsValidate,
      { ids: [lic.id, other] },
      { auth: 'required', schema: clientDownloadValidateResultSchema },
    );
    expect(v.valid.map((x) => x.id)).toEqual([lic.id]);
    expect(v.revoked.map((x) => x.id)).toEqual([other]);
    const list = await client.get(CLIENT_ENDPOINTS.downloads, {
      auth: 'required',
      schema: clientListOf(clientDownloadLicenseSchema),
    });
    expect(list.map((l) => l.trackId)).toEqual([T1]);
  });

  it("push token ro'yxatdan o'tadi va o'chiriladi", async () => {
    const { client, login } = authedMock();
    await login();
    await expect(
      client.post(
        CLIENT_ENDPOINTS.pushTokens,
        { token: 'fcm-token-123456', provider: 'fcm', platform: 'android' },
        { auth: 'required' },
      ),
    ).resolves.toBeNull();
    await expect(
      client.post(
        CLIENT_ENDPOINTS.pushTokensUnregister,
        { token: 'fcm-token-123456' },
        { auth: 'required' },
      ),
    ).resolves.toBeNull();
  });
});

describe('pleylist sinxronlash', () => {
  function fakeServer(initial: ClientPlaylistDetail[] = []) {
    const db = new Map(initial.map((p) => [p.id, { ...p, tracks: [...p.tracks] }]));
    let seq = 100;
    const track = (id: string) => ({ ...TRACKS.find((t) => t.id === id)! });
    const summary = (p: ClientPlaylistDetail): ClientPlaylistSummary => {
      const { tracks: _t, totalDurationSec: _d, ...rest } = p;
      return { ...rest, trackCount: p.tracks.length };
    };
    const calls: string[] = [];
    const deps: PlaylistSyncDeps = {
      mine: async () => [...db.values()].map(summary),
      get: async (id) => db.get(id)!,
      create: async ({ title }) => {
        calls.push(`create:${title}`);
        const p: ClientPlaylistDetail = {
          id: `00000000-0000-4000-8000-000000000${++seq}`,
          title,
          description: null,
          coverUrl: null,
          owner: { id: 'u', displayName: 'U' },
          trackCount: 0,
          isPublic: false,
          editorial: false,
          tracks: [],
          totalDurationSec: 0,
        };
        db.set(p.id, p);
        return summary(p);
      },
      addTracks: async (id, ids) => {
        calls.push(`add:${ids.length}`);
        db.get(id)!.tracks.push(...ids.map(track));
      },
      removeTrack: async (id, tid) => {
        calls.push('remove');
        const p = db.get(id)!;
        p.tracks = p.tracks.filter((t) => t.id !== tid);
      },
      reorder: async (id, ids) => {
        calls.push('reorder');
        const p = db.get(id)!;
        p.tracks = ids.map(track);
      },
      now: () => 1,
    };
    return { db, deps, calls };
  }

  it('mahalliy pleylistni serverga yaratadi, serverdagini qurilmaga yuklaydi', async () => {
    const remote: ClientPlaylistDetail = {
      id: '00000000-0000-4000-8000-000000000001',
      title: 'Boshqa qurilma',
      description: null,
      coverUrl: null,
      owner: { id: 'u', displayName: 'U' },
      trackCount: 1,
      isPublic: false,
      editorial: false,
      tracks: [TRACKS[2]!],
      totalDurationSec: 1,
    };
    const { deps, calls } = fakeServer([remote]);
    const res = await syncPlaylists(
      [{ id: 'local-1', title: 'Mahalliy', trackIds: [T1, T2], createdAt: 0 }],
      deps,
    );
    expect(calls).toEqual(['create:Mahalliy', 'add:2']);
    expect(res.errors).toBe(0);
    expect(res.playlists.find((p) => p.id === 'local-1')?.remoteId).toBeTruthy();
    expect(res.playlists.find((p) => p.remoteId === remote.id)?.trackIds).toEqual([T3]);
  });

  it('dirty pleylist farqi yuboriladi; toza nusxa server holatini oladi; xato keyingi safarga qoladi', async () => {
    const { deps, db } = fakeServer();
    const first = await syncPlaylists(
      [{ id: 'l', title: 'A', trackIds: [T1, T2], createdAt: 0 }],
      deps,
    );
    const pl = first.playlists[0]!;
    const second = await syncPlaylists([{ ...pl, trackIds: [T3, T1], dirty: true }], deps);
    expect(db.get(pl.remoteId!)!.tracks.map((t) => t.id)).toEqual([T3, T1]);
    expect(second.playlists[0]!.dirty).toBe(false);

    db.get(pl.remoteId!)!.tracks = [TRACKS[1]!];
    const third = await syncPlaylists([{ ...pl, trackIds: [T3, T1], dirty: false }], deps);
    expect(third.playlists[0]!.trackIds).toEqual([T2]);

    const failing = { ...deps, addTracks: async () => Promise.reject(new Error('offline')) };
    const fourth = await syncPlaylists([{ ...pl, trackIds: [T1, T2, T3], dirty: true }], failing);
    expect(fourth.errors).toBe(1);
    expect(fourth.playlists[0]!.dirty).toBe(true);
  });
});

describe('offline yuklab olish (server litsenziyasi + AES-GCM)', () => {
  const random = (n: number) => new Uint8Array(randomBytes(n));
  function memoryFs(): OfflineFs {
    const files = new Map<string, Uint8Array>();
    return {
      write: async (p, b) => void files.set(p, new Uint8Array(b)),
      read: async (p) => files.get(p)!,
      exists: (p) => files.has(p),
      remove: (p) => void files.delete(p),
      list: (dir) =>
        [...files.keys()]
          .filter((k) => k.startsWith(`${dir}/`))
          .map((k) => k.slice(dir.length + 1)),
      uri: (p) => `file:///${p}`,
    };
  }
  const lic = (
    trackId: string,
    status: ClientDownloadLicense['status'],
    url?: string,
  ): ClientDownloadLicense => ({
    id: `lic-${trackId}`,
    trackId,
    status,
    quality: 'normal',
    licenseExpiresAt: new Date(10_000).toISOString(),
    keyVersion: 1,
    keyIds: [],
    url: url ?? null,
    urlExpiresAt: url ? new Date(5_000).toISOString() : null,
  });

  it("yuklaydi, server muddatini saqlaydi, qayta ochilganda manifest tiklanadi, bekor qilinganini o'chiradi", async () => {
    const fs = memoryFs();
    const m = new Map<string, string>();
    const fixedKeys = createInstallKeyProvider(
      { get: async (k) => m.get(k) ?? null, set: async (k, v) => void m.set(k, v) },
      random,
    );
    let now = 0;
    const store = createOfflineStore({ fs, keys: fixedKeys, random, now: () => now });
    const revoked = new Set<string>();
    const removed: string[] = [];
    const dl = createOfflineDownloads({
      api: {
        request: async (id) => lic(id, 'active', `https://cdn.test/${id}`),
        validate: async (ids) => ({
          valid: ids
            .filter((id) => !revoked.has(id))
            .map((id) => ({ id, licenseExpiresAt: new Date(50_000).toISOString() })),
          revoked: ids
            .filter((id) => revoked.has(id))
            .map((id) => ({ id, reason: 'premium_expired' })),
        }),
        remove: async (id) => void removed.push(id),
      },
      store,
      fetchBytes: async () => new Uint8Array([1, 2, 3]),
    });
    const entry = await dl.download(T1);
    expect(entry.licenseExpiresAt).toBe(10_000);
    await dl.download(T2);

    // Ilova qayta ochildi: yangi ombor nusxasi manifestni diskdan o'qiydi.
    const reopened = createOfflineStore({ fs, keys: fixedKeys, random, now: () => now });
    await reopened.hydrate();
    expect(reopened.isLicenseValid(T1)).toBe(true);
    await expect(reopened.read(T1)).resolves.toEqual(new Uint8Array([1, 2, 3]));

    revoked.add(`lic-${T2}`);
    now = 20_000;
    const res = await dl.validate();
    expect(res).toEqual({ renewed: [T1], removed: [T2] });
    expect(store.has(T2)).toBe(false);

    await dl.remove(T1);
    expect(removed).toEqual([`lic-${T1}`]);
    expect(reopened.entry(T1)?.licenseId).toBe(`lic-${T1}`);
    expect(store.list()).toEqual([]);
  });

  it("havola yoki faol litsenziya bo'lmasa saqlamaydi", async () => {
    const store = createOfflineStore({
      fs: memoryFs(),
      keys: { getKey: async () => random(32) },
      random,
    });
    const mk = (l: ClientDownloadLicense) =>
      createOfflineDownloads({
        api: {
          request: async () => l,
          validate: async () => ({ valid: [], revoked: [] }),
          remove: async () => undefined,
        },
        store,
        fetchBytes: async () => new Uint8Array([1]),
      });
    await expect(mk(lic(T1, 'active')).download(T1)).rejects.toEqual(new DownloadError('NO_URL'));
    await expect(mk(lic(T1, 'revoked', 'https://x')).download(T1)).rejects.toEqual(
      new DownloadError('NOT_ACTIVE'),
    );
    await expect(
      mk(lic(T1, 'active', 'https://cdn.test/a/master.m3u8?sig=1')).download(T1),
    ).rejects.toEqual(new DownloadError('UNSUPPORTED_FORMAT'));
    expect(store.list()).toEqual([]);
  });
});

describe('push token', () => {
  it("faqat o'zgarganda yuboradi, ruxsat yo'q bo'lsa yubormaydi, chiqishda o'chiradi", async () => {
    let last: string | null = null;
    let token: string | null = 'apns-token-0001';
    const sent: unknown[] = [];
    const deleted: string[] = [];
    const push = createPushRegistration({
      getToken: async () => (token ? { token, provider: 'apns' } : null),
      platform: 'ios',
      locale: () => 'ru',
      register: async (b) => void sent.push(b),
      unregister: async (t) => void deleted.push(t),
      lastSent: { get: async () => last, set: async (v) => void (last = v) },
    });
    expect(await push.sync()).toBe('registered');
    expect(await push.sync()).toBe('unchanged');
    expect(sent).toEqual([{ token: 'apns-token-0001', provider: 'apns', locale: 'ru' }]);
    await push.unregister();
    expect(deleted).toEqual(['apns-token-0001']);
    token = null;
    expect(await push.sync()).toBe('denied');
  });
});
