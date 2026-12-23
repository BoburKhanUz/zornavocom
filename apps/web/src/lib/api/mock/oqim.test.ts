import { beforeEach, describe, expect, it } from 'vitest';
import type { UserMe } from '@zornavo/shared';
import { createMockOqimApi, mockOqimCapabilities, OQIM_MOCK_KEY } from './oqim';
import { TRACKS, ids } from './seed';

const user = { id: 'u1', premium: false } as unknown as UserMe;
const fail = (statusCode: number, code: string): never => {
  throw Object.assign(new Error(code), { statusCode, code });
};
const api = () =>
  createMockOqimApi({
    delay: async (fn) => fn(),
    fail,
    user: () => user,
    requireUser: () => user,
    trackSummary: (n) => ({ id: ids.track(n), title: `T${n}`, durationSec: 1, explicit: false, coverUrl: null, artists: [], album: null, playCount: 0 }),
  });
const DEF = { activity: null, familiarity: 'mixed' as const, moods: [], languages: [] };

describe('mock oqim — kirish rejimlari va holatlar', () => {
  beforeEach(() => localStorage.removeItem(OQIM_MOCK_KEY));

  it('standart (all): boshlash va sozlash ochiq; ketma-ket takror yo\'q', async () => {
    expect(mockOqimCapabilities(user)).toEqual({ oqimCanPlay: true, oqimCanTune: true });
    const b = await api().start({ ...DEF, moods: ['calm'] });
    expect(b.tracks.length).toBeGreaterThan(0);
    expect(new Set(b.tracks.map((t) => t.id)).size).toBe(b.tracks.length);
  });

  it('premium rejimi: bepul foydalanuvchiga 403 PREMIUM_REQUIRED', async () => {
    localStorage.setItem(OQIM_MOCK_KEY, JSON.stringify({ access: 'premium' }));
    expect(mockOqimCapabilities(user)).toEqual({ oqimCanPlay: false, oqimCanTune: false });
    await expect(api().start(DEF)).rejects.toMatchObject({ code: 'PREMIUM_REQUIRED' });
  });

  it('tuning_premium: standart oqim ochiq, sozlash va "yoqmadi" — 403', async () => {
    localStorage.setItem(OQIM_MOCK_KEY, JSON.stringify({ access: 'tuning_premium' }));
    const a = api();
    const b = await a.start(DEF);
    await expect(a.start({ ...DEF, activity: 'workout' })).rejects.toMatchObject({ code: 'PREMIUM_REQUIRED' });
    await expect(a.feedback(b.sessionId, { trackId: b.tracks[0]!.id, kind: 'dislike' })).rejects.toMatchObject({ code: 'PREMIUM_REQUIRED' });
    await expect(a.feedback(b.sessionId, { trackId: b.tracks[0]!.id, kind: 'skip', positionMs: 1000 })).resolves.toMatchObject({ earlySkip: true });
  });

  it('mos trek yo\'q bo\'lsa filtrlar yumshatiladi; dislike keyingi to\'plamdan chiqariladi', async () => {
    localStorage.setItem(OQIM_MOCK_KEY, JSON.stringify({ empty: true }));
    const a = api();
    const b = await a.start({ ...DEF, moods: ['sad'], languages: ['ru'] });
    expect(b.relaxed.length).toBeGreaterThan(0);
    const target = b.tracks[0]!.id;
    await a.feedback(b.sessionId, { trackId: target, kind: 'dislike' });
    for (let i = 0; i < 5; i++) expect((await a.next(b.sessionId)).tracks.map((t) => t.id)).not.toContain(target);
    expect((await a.dislikes()).items.map((d) => d.track.id)).toContain(target);
    await a.setDislike(target, false);
    expect((await a.dislikes()).items).toHaveLength(0);
  });

  it('seedTrackId: urug\' to\'plamda yo\'q, shu artist oldinda; noma\'lum — 404', async () => {
    const a = api();
    const seed = TRACKS[0]!;
    const b = await a.start(DEF, ids.track(seed.n));
    expect(b.seedTrackId).toBe(ids.track(seed.n));
    expect(b.tracks.map((t) => t.id)).not.toContain(ids.track(seed.n));
    const sameArtist = TRACKS.filter((t) => t.n !== seed.n && t.artists[0] === seed.artists[0]).map((t) => ids.track(t.n));
    if (sameArtist.length) expect(sameArtist).toContain(b.tracks[0]!.id);
    expect((await a.start(DEF)).seedTrackId).toBeNull();
    await expect(a.start(DEF, '00000000-0000-4000-8000-000000000000')).rejects.toMatchObject({ code: 'TRACK_NOT_FOUND' });
  });
});
