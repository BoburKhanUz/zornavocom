import {
  OQIM_DEFAULT_SETTINGS,
  oqimCapabilities,
  oqimSettingsSchema,
  type OqimAccessMode,
  type OqimBatch,
  type OqimCapabilities,
  type OqimFilterGroup,
  type OqimSettings,
  type TrackSummary,
  type UserMe,
  type WaveSeed,
} from '@zornavo/shared';
import { ALBUMS, ARTISTS, TRACKS, ids, type SeedTrack } from './seed';
import type { OqimApi } from '../oqim';

/**
 * Faqat dev/demo (mock rejim). `localStorage['zv-oqim-mock']`: `{ access?: 'premium'|'tuning_premium'|'all',
 * premium?: boolean, empty?: boolean }` — kirish rejimi va qulflangan holatlarni ko'rish uchun.
 * Standart: `access: 'all'` (namoyishda funksiya ochiq). Trek atributlari (kayfiyat, til, faollik) — `n` dan
 * deterministik soxta qiymatlar; haqiqiy algoritm serverda (apps/api/src/recommendations/oqim).
 */
export const OQIM_MOCK_KEY = 'zv-oqim-mock';
interface OqimMockState {
  access?: OqimAccessMode;
  premium?: boolean;
  /** `true` — to'rt filtr birga mos kelmaydi ("filtrlar yumshatildi"); `'none'` — umuman trek yo'q ("mos trek topilmadi"). */
  empty?: boolean | 'none';
}
export function readOqimMock(): OqimMockState {
  try {
    return JSON.parse(localStorage.getItem(OQIM_MOCK_KEY) ?? '{}') as OqimMockState;
  } catch {
    return {};
  }
}
export function mockOqimCapabilities(user: UserMe | null): OqimCapabilities {
  const s = readOqimMock();
  return oqimCapabilities(s.access ?? 'all', Boolean(user?.premium || s.premium));
}

export interface MockOqimCtx {
  delay<T>(fn: () => T): Promise<T>;
  fail(statusCode: number, code: string, message: string): never;
  user(): UserMe | null;
  requireUser(): UserMe;
  trackSummary(n: number): TrackSummary;
}

const MOODS = ['energetic', 'happy', 'calm', 'sad', 'romantic'] as const;
const LANGS = ['uz', 'uz', 'uz', 'ru', 'foreign', 'instrumental'] as const;
const attrs = (t: SeedTrack) => ({
  mood: MOODS[t.n % MOODS.length]!,
  language: LANGS[t.n % LANGS.length]!,
  energy: ((t.n * 37) % 100) / 100,
});

function matches(t: SeedTrack, s: OqimSettings, groups: Set<OqimFilterGroup>): boolean {
  const a = attrs(t);
  if (groups.has('mood') && s.moods.length && !s.moods.includes(a.mood)) return false;
  if (groups.has('language') && s.languages.length && !s.languages.includes(a.language))
    return false;
  if (groups.has('activity') && s.activity) {
    const high = ['workout', 'celebration', 'wake_up'].includes(s.activity);
    const low = ['sleep', 'relax', 'focus'].includes(s.activity);
    if ((high && a.energy < 0.45) || (low && a.energy > 0.6)) return false;
  }
  return true;
}

export function createMockOqimApi(ctx: MockOqimCtx): OqimApi {
  let prefs: { settings: OqimSettings; updatedAt: string | null } = {
    settings: OQIM_DEFAULT_SETTINGS,
    updatedAt: null,
  };
  const sessions = new Map<
    string,
    {
      settings: OqimSettings;
      seen: Set<number>;
      excluded: Set<number>;
      seed: SeedTrack | null;
      near: { artists: number[]; album: number | null } | null;
      wave: WaveSeed | null;
    }
  >();
  const dislikes = new Map<string, string>();
  let seq = 0;

  const caps = () => mockOqimCapabilities(ctx.user());
  const premiumRequired = (): never => ctx.fail(403, 'PREMIUM_REQUIRED', 'Premium required');
  const requirePlay = () => (caps().oqimCanPlay ? undefined : premiumRequired());
  const requireTune = () => (caps().oqimCanTune ? undefined : premiumRequired());
  const isDefault = (s: OqimSettings) =>
    !s.activity && s.familiarity === 'mixed' && !s.moods.length && !s.languages.length;

  const batch = (sid: string, limit: number): OqimBatch => {
    const s = sessions.get(sid) ?? ctx.fail(404, 'OQIM_NOT_FOUND', 'Session not found');
    const order: OqimFilterGroup[] = ['mood', 'activity', 'language', 'familiarity'];
    const groups = new Set<OqimFilterGroup>(order);
    const relaxed: OqimFilterGroup[] = [];
    const empty = readOqimMock().empty;
    const pool = () =>
      TRACKS.filter(
        (t) =>
          !s.excluded.has(t.n) &&
          !dislikes.has(ids.track(t.n)) &&
          empty !== 'none' &&
          !(empty && groups.size === 4) &&
          matches(t, s.settings, groups),
      );
    let candidates = pool();
    for (const g of order) {
      if (candidates.length >= Math.min(limit, 3)) break;
      groups.delete(g);
      relaxed.push(g);
      candidates = pool();
    }
    let fresh = candidates.filter((t) => !s.seen.has(t.n));
    if (fresh.length < limit) {
      s.seen.clear();
      fresh = candidates;
    }
    // Aralashtirish (deterministik emas — har to'plam boshqacha) + ketma-ket bir artist bo'lmasin.
    // Urug' trek: shu artist, so'ng shu albom oldinda (haqiqiy og'irliklar — serverda).
    const seed = s.near;
    const near = (t: SeedTrack) =>
      !seed
        ? 0
        : (t.artists[0] === seed.artists[0] ? 2 : 0) +
          (t.album === seed.album ? 1 : 0) +
          (t.artists.some((a) => seed.artists.includes(a)) ? 0.5 : 0);
    const shuffled = [...fresh]
      .map((t) => ({ t, k: near(t) + Math.random() * 0.9 }))
      .sort((a, b) => b.k - a.k)
      .map((x) => x.t);
    const out: SeedTrack[] = [];
    for (const t of shuffled) {
      if (out.length >= limit) break;
      if (out.length && out[out.length - 1]!.artists[0] === t.artists[0]) continue;
      out.push(t);
    }
    out.forEach((t) => s.seen.add(t.n));
    return {
      sessionId: sid,
      settings: s.settings,
      tracks: out.map((t) => ctx.trackSummary(t.n)),
      relaxed,
      seedTrackId: s.seed ? ids.track(s.seed.n) : null,
      seed: s.wave,
    };
  };

  return {
    preferences: () => ctx.delay(() => (ctx.requireUser(), prefs)),
    savePreferences: (input) =>
      ctx.delay(() => {
        ctx.requireUser();
        const settings = oqimSettingsSchema.parse(input);
        if (!isDefault(settings)) requireTune();
        prefs = { settings, updatedAt: new Date().toISOString() };
        return prefs;
      }),
    start: (input, seedInput) =>
      ctx.delay(() => {
        ctx.requireUser();
        requirePlay();
        const settings = oqimSettingsSchema.parse(input);
        if (!isDefault(settings)) requireTune();
        prefs = { settings, updatedAt: new Date().toISOString() };
        const sid = `mock-oqim-${Date.now().toString(36)}-${++seq}`;
        let seed: SeedTrack | null = null;
        let near: { artists: number[]; album: number | null } | null = null;
        let wave: WaveSeed | null = null;
        if (seedInput?.type === 'track') {
          seed =
            TRACKS.find((t) => ids.track(t.n) === seedInput.id) ??
            ctx.fail(404, 'TRACK_NOT_FOUND', 'Track not found');
          near = { artists: seed.artists, album: seed.album };
          wave = { type: 'track', id: seedInput.id, title: seed.title };
        } else if (seedInput?.type === 'artist') {
          const a =
            ARTISTS.find((x) => ids.artist(x.n) === seedInput.id) ??
            ctx.fail(404, 'ARTIST_NOT_FOUND', 'Artist not found');
          near = { artists: [a.n], album: null };
          wave = { type: 'artist', id: seedInput.id, title: a.name };
        } else if (seedInput?.type === 'album') {
          const al =
            ALBUMS.find((x) => ids.album(x.n) === seedInput.id) ??
            ctx.fail(404, 'ALBUM_NOT_FOUND', 'Album not found');
          near = { artists: [al.artist], album: al.n };
          wave = { type: 'album', id: seedInput.id, title: al.title };
        }
        // Urug' trek — joriy trek: to'plamga kirmaydi.
        sessions.set(sid, {
          settings,
          seen: new Set(seed ? [seed.n] : []),
          excluded: new Set(seed ? [seed.n] : []),
          seed,
          near,
          wave,
        });
        return batch(sid, 10);
      }),
    next: (sid) => ctx.delay(() => (ctx.requireUser(), requirePlay(), batch(sid, 8))),
    feedback: (sid, input) =>
      ctx.delay(() => {
        ctx.requireUser();
        const s = sessions.get(sid) ?? ctx.fail(404, 'OQIM_NOT_FOUND', 'Session not found');
        const n =
          TRACKS.find((t) => ids.track(t.n) === input.trackId)?.n ??
          ctx.fail(404, 'OQIM_TRACK_NOT_IN_SESSION', 'Track not in session');
        const active = input.kind === 'dislike' || input.kind === 'less_like_this';
        if (active) requireTune();
        else requirePlay();
        if (active) s.excluded.add(n);
        if (input.kind === 'dislike') dislikes.set(input.trackId, new Date().toISOString());
        return {
          accepted: true as const,
          excluded: active,
          earlySkip: input.kind === 'skip' && (input.positionMs ?? 0) < 30_000,
        };
      }),
    dislikes: () =>
      ctx.delay(() => {
        ctx.requireUser();
        const items = [...dislikes.entries()]
          .map(([id, createdAt]) => {
            const t = TRACKS.find((x) => ids.track(x.n) === id);
            return t ? { track: ctx.trackSummary(t.n), createdAt } : null;
          })
          .filter((x): x is NonNullable<typeof x> => x !== null)
          .reverse();
        return { items, nextCursor: null };
      }),
    setDislike: (trackId, on) =>
      ctx.delay(() => {
        ctx.requireUser();
        if (on) {
          requireTune();
          dislikes.set(trackId, new Date().toISOString());
        } else dislikes.delete(trackId);
        return { active: on };
      }),
  };
}
