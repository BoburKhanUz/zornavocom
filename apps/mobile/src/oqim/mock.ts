import {
  OQIM_DEFAULT_SETTINGS,
  oqimCapabilities,
  oqimSettingsSchema,
  type OqimAccessMode,
  type OqimCapabilities,
  type OqimFilterGroup,
  type OqimSettings,
  type TrackSummary,
  type WaveSeed,
} from '@zornavo/shared';
import type { TransportResponse } from '@/api/client';
import { ALBUMS, ARTISTS } from '@/api/mock/data';

/**
 * Mock server uchun oqim marshrutlari (faqat mock rejim). Kirish rejimi web bilan bir xil kalitdan:
 * web (expo web) `localStorage['zv-oqim-mock']` = `{ access?, premium?, empty? }`; standart — `access: 'all'`.
 * Trek atributlari `n` dan deterministik soxta qiymatlar; haqiqiy algoritm serverda.
 */
export const OQIM_MOCK_KEY = 'zv-oqim-mock';
interface OqimMockState {
  access?: OqimAccessMode;
  premium?: boolean;
  /** `true` — to'rt filtr birga mos kelmaydi; `'none'` — umuman trek yo'q. */
  empty?: boolean | 'none';
}
let override: OqimMockState | null = null;
/** Testlar uchun. */
export function setOqimMockState(s: OqimMockState | null) {
  override = s;
}
function readState(): OqimMockState {
  if (override) return override;
  try {
    const ls = (globalThis as { localStorage?: { getItem(k: string): string | null } })
      .localStorage;
    return JSON.parse(ls?.getItem(OQIM_MOCK_KEY) ?? '{}') as OqimMockState;
  } catch {
    return {};
  }
}
export function mockOqimCapabilities(premium: boolean): OqimCapabilities {
  const s = readState();
  return oqimCapabilities(s.access ?? 'all', premium || Boolean(s.premium));
}

const json = (status: number, body: unknown): TransportResponse => ({ status, body });
const error = (statusCode: number, code: string, message: string) =>
  json(statusCode, { statusCode, code, message });
const MOODS = ['energetic', 'happy', 'calm', 'sad', 'romantic'] as const;
const LANGS = ['uz', 'uz', 'uz', 'ru', 'foreign', 'instrumental'] as const;
const sessionUuid = (n: number) => `5e550000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export interface OqimMockCtx {
  method: string;
  parts: string[];
  body: Record<string, unknown>;
  userId: string | null;
  premium: boolean;
  tracks: TrackSummary[];
  withLiked(t: TrackSummary): TrackSummary;
}

export function createOqimMock() {
  let seq = 0;
  const prefs = new Map<string, { settings: OqimSettings; updatedAt: string | null }>();
  const sessions = new Map<
    string,
    {
      userId: string;
      settings: OqimSettings;
      seen: Set<string>;
      excluded: Set<string>;
      seed: TrackSummary | null;
      near: { artistIds: string[]; albumId: string | null } | null;
      wave: WaveSeed | null;
    }
  >();
  const dislikes = new Map<string, Map<string, string>>();
  const myDislikes = (u: string) =>
    dislikes.get(u) ?? (dislikes.set(u, new Map()), dislikes.get(u)!);
  const isDefault = (s: OqimSettings) =>
    !s.activity && s.familiarity === 'mixed' && !s.moods.length && !s.languages.length;

  function batch(
    sid: string,
    limit: number,
    all: TrackSummary[],
    mark: (t: TrackSummary) => TrackSummary,
  ) {
    const s = sessions.get(sid)!;
    const idx = new Map(all.map((t, i) => [t.id, i]));
    const order: OqimFilterGroup[] = ['mood', 'activity', 'language', 'familiarity'];
    const groups = new Set(order);
    const relaxed: OqimFilterGroup[] = [];
    const empty = readState().empty;
    const ok = (t: TrackSummary) => {
      const n = idx.get(t.id)!;
      if (empty === 'none' || (empty && groups.size === 4)) return false;
      if (
        groups.has('mood') &&
        s.settings.moods.length &&
        !s.settings.moods.includes(MOODS[n % 5]!)
      )
        return false;
      if (
        groups.has('language') &&
        s.settings.languages.length &&
        !s.settings.languages.includes(LANGS[n % 6]!)
      )
        return false;
      if (groups.has('activity') && s.settings.activity) {
        const e = ((n * 37) % 100) / 100;
        if (['workout', 'celebration', 'wake_up'].includes(s.settings.activity) && e < 0.45)
          return false;
        if (['sleep', 'relax', 'focus'].includes(s.settings.activity) && e > 0.6) return false;
      }
      return true;
    };
    const pool = () =>
      all.filter((t) => !s.excluded.has(t.id) && !myDislikes(s.userId).has(t.id) && ok(t));
    let c = pool();
    for (const g of order) {
      if (c.length >= Math.min(limit, 3)) break;
      groups.delete(g);
      relaxed.push(g);
      c = pool();
    }
    let fresh = c.filter((t) => !s.seen.has(t.id));
    if (fresh.length < limit) {
      s.seen.clear();
      fresh = c;
    }
    const out: TrackSummary[] = [];
    // Urug' trek: shu artist, so'ng shu albom/feat. ijrochilari oldinda (haqiqiy og'irliklar — serverda).
    const seed = s.near;
    const near = (t: TrackSummary) =>
      !seed
        ? 0
        : (t.artists.some((a) => a.id === seed.artistIds[0]) ? 2 : 0) +
          (t.album && t.album.id === seed.albumId ? 1 : 0) +
          (t.artists.some((a) => seed.artistIds.includes(a.id)) ? 0.5 : 0);
    const shuffled = [...fresh]
      .map((t) => ({ t, k: near(t) + Math.random() * 0.9 }))
      .sort((x, y) => y.k - x.k)
      .map((x) => x.t);
    for (const t of shuffled) {
      if (out.length >= limit) break;
      if (out.length && out[out.length - 1]!.artists[0]?.id === t.artists[0]?.id) continue;
      out.push(t);
    }
    out.forEach((t) => s.seen.add(t.id));
    return {
      sessionId: sid,
      settings: s.settings,
      tracks: out.map(mark),
      relaxed,
      seedTrackId: s.seed?.id ?? null,
      seed: s.wave,
    };
  }

  /** `null` — oqim marshruti emas. */
  function handle(ctx: OqimMockCtx): TransportResponse | null {
    const [a, b, c] = ctx.parts;
    const isOqim = a === 'oqim';
    const isDislikes = a === 'me' && b === 'dislikes';
    if (!isOqim && !isDislikes) return null;
    if (!ctx.userId) return error(401, 'UNAUTHORIZED', 'Login required');
    const uid = ctx.userId;
    const caps = mockOqimCapabilities(ctx.premium);
    const premiumRequired = () => error(403, 'PREMIUM_REQUIRED', 'Premium required');
    const m = ctx.method;
    if (isDislikes) {
      if (m === 'GET' && !c) {
        const items = [...myDislikes(uid).entries()]
          .reverse()
          .map(([id, createdAt]) => ({ track: ctx.tracks.find((t) => t.id === id), createdAt }))
          .filter((x) => x.track)
          .map((x) => ({ ...x, track: ctx.withLiked(x.track!) }));
        return json(200, { items, nextCursor: null });
      }
      if (c && m === 'PUT') {
        if (!caps.oqimCanTune) return premiumRequired();
        myDislikes(uid).set(c, new Date().toISOString());
        return json(200, { active: true });
      }
      if (c && m === 'DELETE') {
        myDislikes(uid).delete(c);
        return json(200, { active: false });
      }
      return null;
    }
    if (b === 'preferences') {
      if (m === 'GET')
        return json(200, prefs.get(uid) ?? { settings: OQIM_DEFAULT_SETTINGS, updatedAt: null });
      const parsed = oqimSettingsSchema.safeParse(ctx.body);
      if (!parsed.success) return error(400, 'VALIDATION_ERROR', 'Invalid settings');
      if (!isDefault(parsed.data) && !caps.oqimCanTune) return premiumRequired();
      const p = { settings: parsed.data, updatedAt: new Date().toISOString() };
      prefs.set(uid, p);
      return json(200, p);
    }
    if (b === 'start' && m === 'POST') {
      if (!caps.oqimCanPlay) return premiumRequired();
      const parsed = oqimSettingsSchema.safeParse(ctx.body.settings ?? {});
      if (!parsed.success) return error(400, 'VALIDATION_ERROR', 'Invalid settings');
      if (!isDefault(parsed.data) && !caps.oqimCanTune) return premiumRequired();
      const str = (k: string) => (typeof ctx.body[k] === 'string' ? (ctx.body[k] as string) : null);
      const seedId = str('seedTrackId');
      const artistId = str('seedArtistId');
      const albumId = str('seedAlbumId');
      if ([seedId, artistId, albumId].filter(Boolean).length > 1)
        return error(400, 'VALIDATION_ERROR', 'Only one seed');
      const seed = seedId ? (ctx.tracks.find((t) => t.id === seedId) ?? null) : null;
      if (seedId && !seed) return error(404, 'TRACK_NOT_FOUND', 'Track not found');
      let near: { artistIds: string[]; albumId: string | null } | null = seed
        ? { artistIds: seed.artists.map((a) => a.id), albumId: seed.album?.id ?? null }
        : null;
      let wave: WaveSeed | null = seed ? { type: 'track', id: seed.id, title: seed.title } : null;
      if (artistId) {
        const a = ARTISTS.find((x) => x.id === artistId);
        if (!a) return error(404, 'ARTIST_NOT_FOUND', 'Artist not found');
        near = { artistIds: [a.id], albumId: null };
        wave = { type: 'artist', id: a.id, title: a.name };
      }
      if (albumId) {
        const al = ALBUMS.find((x) => x.id === albumId);
        if (!al) return error(404, 'ALBUM_NOT_FOUND', 'Album not found');
        near = { artistIds: al.artists.map((a) => a.id), albumId: al.id };
        wave = { type: 'album', id: al.id, title: al.title };
      }
      prefs.set(uid, { settings: parsed.data, updatedAt: new Date().toISOString() });
      const sid = sessionUuid(++seq);
      // Urug' — joriy trek: to'plamga kirmaydi, lekin unga signal qabul qilinadi.
      sessions.set(sid, {
        userId: uid,
        settings: parsed.data,
        seen: new Set(seed ? [seed.id] : []),
        excluded: new Set(seed ? [seed.id] : []),
        seed,
        near,
        wave,
      });
      return json(200, batch(sid, 10, ctx.tracks, ctx.withLiked));
    }
    const s = b ? sessions.get(b) : undefined;
    if (!b || !s || s.userId !== uid) return error(404, 'OQIM_NOT_FOUND', 'Session not found');
    if (c === 'next' && m === 'GET')
      return caps.oqimCanPlay
        ? json(200, batch(b, 8, ctx.tracks, ctx.withLiked))
        : premiumRequired();
    if (c === 'feedback' && m === 'POST') {
      const trackId = String(ctx.body.trackId ?? '');
      const kind = String(ctx.body.kind ?? '');
      if (!s.seen.has(trackId))
        return error(404, 'OQIM_TRACK_NOT_IN_SESSION', 'Track not in session');
      const active = kind === 'dislike' || kind === 'less_like_this';
      if (active && !caps.oqimCanTune) return premiumRequired();
      if (active) s.excluded.add(trackId);
      if (kind === 'dislike') myDislikes(uid).set(trackId, new Date().toISOString());
      return json(200, {
        accepted: true,
        excluded: active,
        earlySkip: kind === 'skip' && Number(ctx.body.positionMs ?? 0) < 30_000,
      });
    }
    return null;
  }

  return { handle };
}
