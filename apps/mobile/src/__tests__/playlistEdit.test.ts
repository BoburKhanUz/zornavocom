import type { ClientPlaylistDetail, ClientPlaylistSummary } from '@zornavo/shared';
import { qualityAllowed } from '@/features/quality';
import { rowShift, targetIndex } from '@/features/reorder';
import { moveItem, syncPlaylists, type PlaylistSyncDeps } from '@/features/playlistSync';
import { normalizationVolume } from '@/player/loudness';

const mockApi = {
  playlists: {
    mine: jest.fn(async (): Promise<ClientPlaylistSummary[]> => []),
    get: jest.fn(),
    create: jest.fn(),
    addTracks: jest.fn(),
    removeTrack: jest.fn(),
    reorder: jest.fn(),
    remove: jest.fn(async () => undefined),
    leave: jest.fn(async () => undefined),
  },
};
jest.mock('@/api', () => ({ api: mockApi, client: { hasTokens: async () => true } }));
const mockAuth = { user: { id: 'me' } as { id: string } | null };
jest.mock('@/stores/auth', () => ({ useAuth: { getState: () => mockAuth } }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { useLibrary } = require('@/stores/library') as typeof import('@/stores/library');

const summary = (
  id: string,
  extra: Partial<ClientPlaylistSummary> = {},
): ClientPlaylistSummary => ({
  id,
  title: `P ${id}`,
  description: null,
  coverUrl: null,
  owner: { id: 'u1', displayName: 'Ali' },
  trackCount: 0,
  isPublic: false,
  editorial: false,
  ...extra,
});

describe('pleylist tartibi (drag & drop)', () => {
  it("moveItem: elementni yangi o'ringa ko'chiradi, chegaradan chiqmaydi", () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b'], 0, 99)).toEqual(['b', 'a']);
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });

  it("targetIndex / rowShift: surish masofasi va qo'shni qatorlar siljishi", () => {
    expect(targetIndex(1, 64 * 2 + 10, 5)).toBe(3);
    expect(targetIndex(1, -500, 5)).toBe(0);
    expect(targetIndex(1, 9999, 5)).toBe(4);
    // 1-qator 3-o'ringa: 2 va 3 yuqoriga siljiydi, 0 va 4 joyida
    expect([0, 2, 3, 4].map((i) => rowShift(i, 1, 3))).toEqual([0, -64, -64, 0]);
    // 3-qator 0-o'ringa: 0..2 pastga
    expect([0, 1, 2, 4].map((i) => rowShift(i, 3, 0))).toEqual([64, 64, 64, 0]);
    expect(rowShift(2, -1, -1)).toBe(0);
  });
});

describe('ovoz balandligini tenglashtirish va sifat chegarasi', () => {
  it("faqat pasaytiradi; o'chirilgan yoki o'lchanmagan bo'lsa — 1", () => {
    expect(normalizationVolume(-6, true)).toBeCloseTo(0.501, 2);
    expect(normalizationVolume(3, true)).toBe(1);
    expect(normalizationVolume(-6, false)).toBe(1);
    expect(normalizationVolume(null, true)).toBe(1);
    expect(normalizationVolume(-80, true)).toBeGreaterThanOrEqual(0.05);
  });

  it('qualityAllowed: tarifdagi maksimal sifatdan yuqorisi qulflanadi', () => {
    expect(qualityAllowed('high', 'normal')).toBe(false);
    expect(qualityAllowed('normal', 'normal')).toBe(true);
    expect(qualityAllowed('high', undefined)).toBe(true);
  });
});

describe("sinxronlash: o'chirish kutilayotgan pleylist qayta yuklanmaydi, hamkorlik bayroqlari", () => {
  it('ignoreRemoteIds va collaborative/isCollaborator', async () => {
    const detail = (id: string): ClientPlaylistDetail => ({
      ...summary(id),
      tracks: [],
      totalDurationSec: 0,
    });
    const deps: PlaylistSyncDeps = {
      mine: async () => [
        summary('r1'),
        summary('r2', { collaborative: true, isCollaborator: true }),
      ],
      get: async (id) => detail(id),
      create: jest.fn(),
      addTracks: jest.fn(),
      removeTrack: jest.fn(),
      reorder: jest.fn(),
      now: () => 1,
      ignoreRemoteIds: ['r1'],
    };
    const res = await syncPlaylists([], deps);
    expect(res.playlists.map((p) => p.remoteId)).toEqual(['r2']);
    expect(res.playlists[0]).toMatchObject({ collaborative: true, isCollaborator: true });
  });
});

describe("kutubxona: o'chirish (bekor qilish bilan), tark etish, tartib", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useLibrary.getState().reset();
    mockApi.playlists.remove.mockClear();
    mockApi.playlists.leave.mockClear();
    mockAuth.user = { id: 'me' };
  });
  afterEach(() => jest.useRealTimers());

  it("o'chirish → bekor qilish: serverga yuborilmaydi, pleylist o'z o'rniga qaytadi", async () => {
    useLibrary.setState({
      playlists: [
        { id: 'a', remoteId: 'ra', title: 'A', trackIds: ['t1'], createdAt: 1 },
        { id: 'b', remoteId: 'rb', title: 'B', trackIds: [], createdAt: 1 },
      ],
    });
    const removed = useLibrary.getState().deletePlaylist('a')!;
    expect(useLibrary.getState().playlists.map((p) => p.id)).toEqual(['b']);
    expect(useLibrary.getState().pendingDeletes).toEqual([{ remoteId: 'ra', leave: false }]);
    useLibrary.getState().restorePlaylist(removed.playlist, removed.index);
    expect(useLibrary.getState().playlists.map((p) => p.id)).toEqual(['a', 'b']);
    expect(useLibrary.getState().playlists[0]!.remoteId).toBe('ra');
    expect(useLibrary.getState().pendingDeletes).toEqual([]);
    await jest.runAllTimersAsync();
    expect(mockApi.playlists.remove).not.toHaveBeenCalled();
  });

  it("bekor qilinmasa — grace muddatidan keyin serverdan o'chiriladi; hamkor — tark etadi", async () => {
    useLibrary.setState({
      playlists: [
        { id: 'a', remoteId: 'ra', title: 'A', trackIds: [], createdAt: 1 },
        {
          id: 'c',
          remoteId: 'rc',
          title: 'C',
          trackIds: [],
          createdAt: 1,
          collaborative: true,
          isCollaborator: true,
        },
      ],
    });
    useLibrary.getState().deletePlaylist('a');
    useLibrary.getState().deletePlaylist('c');
    await jest.advanceTimersByTimeAsync(1000);
    expect(mockApi.playlists.remove).not.toHaveBeenCalled();
    await jest.runAllTimersAsync();
    expect(mockApi.playlists.remove).toHaveBeenCalledWith('ra');
    expect(mockApi.playlists.leave).toHaveBeenCalledWith('rc', 'me');
    expect(useLibrary.getState().pendingDeletes).toEqual([]);
  });

  it('tartib va olib tashlash → bekor qilish', () => {
    useLibrary.setState({
      playlists: [{ id: 'a', title: 'A', trackIds: ['t1', 't2', 't3'], createdAt: 1 }],
    });
    const lib = useLibrary.getState();
    lib.movePlaylistTrack('a', 2, 0);
    expect(useLibrary.getState().playlists[0]!.trackIds).toEqual(['t3', 't1', 't2']);
    expect(useLibrary.getState().playlists[0]!.dirty).toBe(true);
    lib.removeFromPlaylist('a', 't1');
    lib.insertIntoPlaylist('a', 't1', 1);
    expect(useLibrary.getState().playlists[0]!.trackIds).toEqual(['t3', 't1', 't2']);
  });
});
