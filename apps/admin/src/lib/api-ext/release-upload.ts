/**
 * Admin reliz yuklash ("Qo'shiq qo'shish" va ommaviy import): artist yaratish, audio/muqova, reliz, holat va chiqarish.
 * Mock rejimda hammasi xotirada taqlid qilinadi.
 */
import type {
  AdminArtistDetail,
  AdminReleaseCreate,
  AdminReleaseUpdate,
  ArtistAccountLinkResult,
  ArtistAccountUnlinkInput,
  BulkImportReport,
  CatalogArtistPatch,
  ReleaseDetail,
  ReleaseSubmitResult,
  ReleaseType,
} from '@zornavo/shared';
import { ApiRequestError, ticketUpload } from '@zornavo/panel-ui';
import { adminHttp, getApi, isMockMode } from '../api';
import { ARTISTS, catalogAlbums, catalogArtists, catalogTracks, genres } from '../mock-data';

const BASE = '/admin/catalog';
const enc = encodeURIComponent;

/** Treklar soniga qarab reliz turi: 1–3 singl, 4–6 EP, 7+ albom. */
export const releaseTypeFor = (tracks: number): ReleaseType =>
  tracks <= 3 ? 'single' : tracks <= 6 ? 'ep' : 'album';

export type AudioState = 'processing' | 'ready' | 'failed';
/** Relizdagi barcha audio holati: hammasi tayyor bo'lmaguncha chiqarilmaydi. */
export function audioState(r: Pick<ReleaseDetail, 'tracks'>): AudioState {
  const st = r.tracks.map((t) => t.audio?.status);
  if (st.some((s) => !s || s === 'failed')) return 'failed';
  return st.length && st.every((s) => s === 'ready') ? 'ready' : 'processing';
}

export interface ReleaseUploadApi {
  upload(
    kind: 'audio' | 'cover' | 'avatar' | 'banner',
    file: File,
    onProgress?: (f: number) => void,
    signal?: AbortSignal,
  ): Promise<string>;
  createArtist(name: string, ai?: boolean): Promise<{ id: string; name: string }>;
  artist(id: string): Promise<AdminArtistDetail>;
  updateArtist(id: string, body: CatalogArtistPatch): Promise<unknown>;
  /** Hisobga biriktirish: kod sanʼatkorning telefoniga boradi. */
  artistAccountCode(id: string, phone: string): Promise<{ retryAfterSec: number }>;
  linkArtistAccount(id: string, phone: string, code: string): Promise<ArtistAccountLinkResult>;
  /** Hisobdan uzish: `userId` — ekranda koʻrilgan ega (orada almashgan boʻlsa API rad etadi). */
  unlinkArtistAccount(id: string, body: ArtistAccountUnlinkInput): Promise<void>;
  createRelease(body: AdminReleaseCreate): Promise<ReleaseSubmitResult>;
  release(id: string): Promise<ReleaseDetail>;
  updateRelease(id: string, body: AdminReleaseUpdate): Promise<ReleaseDetail>;
  /** Moderatsiyada tasdiqlash. Qaytadi: relizning yangi holati (`published` yoki `scheduled`). */
  publish(moderationItemId: string): Promise<string>;
  checkCsv(csv: string, fileNames: string[]): Promise<BulkImportReport>;
}

function real(): ReleaseUploadApi {
  const c = adminHttp();
  return {
    upload: async (kind, file, onProgress, signal) =>
      (
        await ticketUpload({
          file,
          kind,
          api: c,
          onProgress,
          signal,
          basePath: `${BASE}/uploads`,
        })
      ).uploadId,
    createArtist: (name, ai) => c.post(`${BASE}/artists`, { name, ai }),
    artist: (id) => c.get(`${BASE}/artists/${enc(id)}`),
    updateArtist: (id, body) => c.patch(`${BASE}/artists/${enc(id)}`, body),
    artistAccountCode: (id, phone) =>
      c.post(`/admin/partners/artists/${enc(id)}/account/code`, { phone }),
    linkArtistAccount: (id, phone, code) =>
      c.post(`/admin/partners/artists/${enc(id)}/account`, { phone, code }),
    unlinkArtistAccount: async (id, body) => {
      await c.delete(`/admin/partners/artists/${enc(id)}/account`, { body });
    },
    createRelease: (body) => c.post(`${BASE}/releases`, body),
    release: (id) => c.get(`${BASE}/releases/${enc(id)}`),
    updateRelease: (id, body) => c.patch(`${BASE}/releases/${enc(id)}`, body),
    publish: async (itemId) => {
      const r = await c.post<{
        results: { ok: boolean; status?: string; code?: string; message?: string }[];
      }>('/admin/moderation/decisions', { itemIds: [itemId], decision: 'approve' });
      const one = r.results[0];
      if (!one?.ok) throw new ApiRequestError(409, one?.code ?? 'CONFLICT', one?.message ?? '');
      return one.status ?? 'published';
    },
    checkCsv: (csv, fileNames) =>
      c.post(`${BASE}/import`, { csv, fileNames, allowNewArtists: true, dryRun: true }),
  };
}

function mock(): ReleaseUploadApi {
  const wait = <T>(v: T, ms = 300) => new Promise<T>((r) => setTimeout(() => r(v), ms));
  const id = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}`;
  const store = new Map<string, { at: number; r: ReleaseDetail }>();
  return {
    upload: async (kind, file, onProgress, signal) =>
      (await ticketUpload({ file, kind, api: null, onProgress, signal, basePath: '' })).uploadId,
    createArtist: (name) => wait({ id: id('art'), name }),
    artist: (aid) => {
      const a = mockArtist(aid);
      return wait({
        id: a.id,
        name: a.name,
        slug: a.id,
        bio: 'Estrada xonandasi.',
        city: 'Toshkent',
        socials: { instagram: 'https://instagram.com/zornavo' },
        ...artistExtra.get(aid),
        avatarUrl: null,
        bannerUrl: null,
        verified: a.verified,
        ai: a.ai,
        status: a.status,
        tracks: a.tracks,
        account: a.account
          ? {
              userId: `u_${a.id}`,
              name: a.account,
              phone: '+998 90 *** ** 67',
              since: '2026-10-05T09:00:00.000Z',
            }
          : null,
      });
    },
    updateArtist: async (aid, b) => {
      const { avatarUploadId: _a, bannerUploadId: _b, ...rest } = b;
      artistExtra.set(aid, { ...artistExtra.get(aid), ...(rest as Partial<AdminArtistDetail>) });
      if (b.name) await getApi().update('catalogArtists', aid, { name: b.name });
      return wait(null);
    },
    artistAccountCode: () => wait({ retryAfterSec: 60 }),
    linkArtistAccount: async (aid, phone, code) => {
      if (code === '000000') throw new ApiRequestError(400, 'OTP_INVALID', 'Kod xato');
      const a = mockArtist(aid);
      await getApi().update('catalogArtists', aid, { account: a.name });
      a.account = a.name;
      return wait({
        account: {
          userId: `u_${aid}`,
          name: a.name,
          phone: `${phone.slice(0, 4)} ${phone.slice(4, 6)} *** ** ${phone.slice(-2)}`,
          since: new Date().toISOString(),
        },
        created: !phone.endsWith('1'),
      });
    },
    unlinkArtistAccount: async (aid) => {
      const a = mockArtist(aid);
      await getApi().update('catalogArtists', aid, { account: null });
      a.account = null;
      await wait(null);
    },
    createRelease: (b) => {
      const rel = {
        id: id('alb'),
        title: b.title,
        type: b.type,
        status: 'in_review',
        tracks: b.tracks.map((x) => ({
          id: id('trk'),
          title: x.title,
          audio: { uploadId: x.audioUploadId, status: 'processing', fileName: null },
        })),
      } as unknown as ReleaseDetail;
      store.set(rel.id, { at: Date.now(), r: rel });
      return wait({ release: rel, moderationItemId: rel.id, isrcConflicts: [], jobId: null });
    },
    release: (rid) => {
      const x = store.get(rid) ?? mockDetail(rid, store);
      const ready = Date.now() - x.at > 5000;
      return wait({
        ...x.r,
        tracks: x.r.tracks.map((tr) => ({
          ...tr,
          audio: tr.audio && { ...tr.audio, status: ready ? 'ready' : 'processing' },
        })),
      });
    },
    updateRelease: async (rid, b) => {
      const x = store.get(rid) ?? mockDetail(rid, store);
      const { tracks, coverUploadId: _c, ...rest } = b;
      const byId = new Map(x.r.tracks.map((tr) => [tr.id, tr]));
      x.r = {
        ...x.r,
        ...rest,
        tracks: (tracks ?? x.r.tracks.map((tr) => ({ id: tr.id }))).map((p) => {
          const {
            composer: _co,
            lyricist: _ly,
            featuredArtistIds: _f,
            artistShares: _s,
            ...d
          } = p as NonNullable<typeof tracks>[number];
          return { ...byId.get(p.id)!, ...d };
        }),
      };
      if (b.title) await getApi().update('albums', rid, { title: b.title });
      return wait(x.r);
    },
    publish: (rid) => {
      const x = store.get(rid);
      if (x) x.r = { ...x.r, status: 'published' };
      return wait('published');
    },
    checkCsv: () =>
      wait({
        jobId: id('job'),
        dryRun: true,
        status: 'completed',
        totalRows: 0,
        validRows: 0,
        failedRows: 0,
        createdTracks: 0,
        rows: [],
      }),
  };
}

const artistExtra = new Map<string, Partial<AdminArtistDetail>>();
function mockArtist(aid: string) {
  const a = catalogArtists.find((x) => x.id === aid);
  if (!a) throw new ApiRequestError(404, 'ARTIST_NOT_FOUND', 'Artist topilmadi');
  return a;
}

/** Mock: katalog ro'yxatidagi relizning to'liq ko'rinishi. */
function mockDetail(rid: string, store: Map<string, { at: number; r: ReleaseDetail }>) {
  const a = catalogAlbums.find((x) => x.id === rid);
  if (!a) throw new ApiRequestError(404, 'NOT_FOUND', 'Reliz topilmadi');
  const at = catalogAlbums.indexOf(a);
  const r = {
    id: a.id,
    title: a.title,
    type: a.type,
    status: a.status,
    primaryArtist: { id: `art_${ARTISTS.indexOf(a.artist)}`, name: a.artist },
    genreId: genres[0]!.id,
    language: 'uz',
    cover: null,
    releaseDate: a.releasedAt.slice(0, 10),
    copyrightLine: null,
    tracks: catalogTracks.slice(at, at + Math.min(a.tracks, 3)).map((x, i) => ({
      id: x.id,
      title: x.title,
      position: i + 1,
      durationMs: x.durationSec * 1000,
      explicit: x.explicit,
      ai: x.ai,
      isrc: x.isrc,
      credits: [{ role: 'composer', name: 'Akmal Karimov', artistId: null }],
      audio: { uploadId: x.id, status: 'ready', fileName: `${x.title}.wav` },
    })),
  } as unknown as ReleaseDetail;
  const entry = { at: 0, r };
  store.set(rid, entry);
  return entry;
}

let instance: ReleaseUploadApi | null = null;
export function releaseUploadApi(): ReleaseUploadApi {
  instance ??= isMockMode() ? mock() : real();
  return instance;
}
