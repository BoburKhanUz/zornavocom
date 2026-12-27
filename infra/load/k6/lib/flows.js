// Foydalanuvchi oqimlari: anonim o'qish va avtorizatsiyalangan tinglovchi.
import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import {
  albumId,
  cleanTrackId,
  artistId,
  editorialId,
  ipFor,
  pick,
  randomIp,
  searchQuery,
  suggestQuery,
  trackId,
  uid,
  userPlaylistId,
  uuid4,
} from './data.js';

/** Bir yoki bir nechta API instansiyasi (vergul bilan) — so'rovlar tasodifiy taqsimlanadi (LB o'rniga). */
export const BASES = (__ENV.BASE_URL || 'http://127.0.0.1:57461')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const base = () => BASES[Math.floor(Math.random() * BASES.length)];
/** Qidiruv ulushi koeffitsienti (0 — qidiruvsiz, masalan Meilisearch o'chiq holatni alohida o'lchash uchun). */
const SEARCH_WEIGHT = Number(__ENV.SEARCH_WEIGHT ?? 1);
const LANGS = ['uz-Latn,uz;q=0.9', 'ru-RU,ru;q=0.9', 'uz-Cyrl', 'en-US,en;q=0.8'];

/** Seed yaratgan tokenlar (infra/load/seed/tokens.cjs — API'ning haqiqiy JWT imzolovchisi). */
const TOKENS = new SharedArray('tokens', () => {
  try {
    return JSON.parse(open(__ENV.TOKENS_FILE || '../../data/tokens.json'));
  } catch (e) {
    return [];
  }
});

function get(path, name, group, headers) {
  const res = http.get(`${base()}${path}`, { headers, tags: { name, group } });
  check(res, { [`${name} 2xx`]: (r) => r.status >= 200 && r.status < 300 });
  return res;
}

function send(method, path, body, name, group, headers) {
  // Tanasiz so'rovda Content-Type yuborilmaydi (Fastify bo'sh JSON tanani rad etadi — haqiqiy klientlar ham yubormaydi).
  const res = http.request(
    method,
    `${base()}${path}`,
    body === null ? null : JSON.stringify(body),
    {
      headers: body === null ? headers : { ...headers, 'Content-Type': 'application/json' },
      tags: { name, group },
    },
  );
  check(res, { [`${name} 2xx`]: (r) => r.status >= 200 && r.status < 300 });
  return res;
}

// ---------------------------------------------------------------- anonim
const anonRoutes = [
  [18, (h) => get('/home', 'GET /home', 'hot', h)],
  [18, (h) => get(`/tracks/${trackId()}`, 'GET /tracks/:id', 'hot', h)],
  [12, (h) => get(`/albums/${albumId()}`, 'GET /albums/:id', 'hot', h)],
  [12, (h) => get(`/artists/${artistId()}`, 'GET /artists/:id', 'hot', h)],
  [6, (h) => get('/charts/daily', 'GET /charts/:period', 'hot', h)],
  [3, (h) => get('/charts', 'GET /charts', 'hot', h)],
  [6, (h) => get(`/playlists/${editorialId()}`, 'GET /playlists/:id', 'hot', h)],
  [3, (h) => get(`/artists/${artistId()}/top-tracks`, 'GET /artists/:id/top-tracks', 'hot', h)],
  [3, (h) => get('/genres', 'GET /genres', 'hot', h)],
  [3, (h) => get('/collections?limit=20', 'GET /collections', 'hot', h)],
  [
    8 * SEARCH_WEIGHT,
    (h) => get(`/search?q=${encodeURIComponent(searchQuery())}`, 'GET /search', 'search', h),
  ],
  [
    8 * SEARCH_WEIGHT,
    (h) =>
      get(
        `/search/suggest?q=${encodeURIComponent(suggestQuery())}`,
        'GET /search/suggest',
        'search',
        h,
      ),
  ],
];

export function anonymous() {
  const headers = {
    'CF-Connecting-IP': randomIp(),
    'Accept-Language': LANGS[Math.floor(Math.random() * LANGS.length)],
    'User-Agent': 'zornavo-k6/1.0',
  };
  pick(anonRoutes)(headers);
}

// ---------------------------------------------------------------- tinglovchi
function listenerHeaders() {
  if (!TOKENS.length)
    throw new Error('tokens.json topilmadi — infra/load/seed/tokens.cjs ni ishga tushiring');
  const t = TOKENS[Math.floor(Math.random() * TOKENS.length)];
  return {
    user: t,
    headers: {
      Authorization: `Bearer ${t.token}`,
      'CF-Connecting-IP': ipFor(2_000_000 + t.n), // foydalanuvchiga barqaror IP
      'Accept-Language': 'uz-Latn',
      'User-Agent': 'Zornavo/1.0 (Android 14) k6',
      'X-Device-Id': `k6-device-${t.n}`,
    },
  };
}

function playEvents() {
  const n = 1 + Math.floor(Math.random() * 5);
  const events = [];
  const now = Date.now();
  for (let i = 0; i < n; i++) {
    const listened = Math.random() < 0.2 ? 8000 : 60000 + Math.floor(Math.random() * 120000);
    events.push({
      clientEventId: uuid4(),
      trackId: trackId(),
      occurredAt: new Date(now - (n - i) * 200000).toISOString(),
      durationListenedMs: listened,
      source: 'playlist',
      skipped: listened < 30000,
      quality: 'normal',
      platform: 'android',
    });
  }
  return { events };
}

const listenerRoutes = [
  [14, (c) => get('/home', 'GET /home (auth)', 'hot', c.headers)],
  [10, (c) => get(`/tracks/${trackId()}`, 'GET /tracks/:id (auth)', 'hot', c.headers)],
  [8, (c) => get(`/albums/${albumId()}`, 'GET /albums/:id (auth)', 'hot', c.headers)],
  [8, (c) => get(`/artists/${artistId()}`, 'GET /artists/:id (auth)', 'hot', c.headers)],
  [
    16,
    (c) => get(`/tracks/${cleanTrackId()}/stream`, 'GET /tracks/:id/stream', 'stream', c.headers),
  ],
  [12, (c) => send('POST', '/plays', playEvents(), 'POST /plays', 'write', c.headers)],
  [5, (c) => get('/me', 'GET /me', 'hot', c.headers)],
  [5, (c) => get('/me/likes/tracks?limit=50', 'GET /me/likes/tracks', 'hot', c.headers)],
  [4, (c) => get('/me/playlists', 'GET /me/playlists', 'hot', c.headers)],
  [3, (c) => get('/me/history?limit=50', 'GET /me/history', 'hot', c.headers)],
  [3, (c) => get('/player/entitlements', 'GET /player/entitlements', 'hot', c.headers)],
  [4, (c) => get(`/playlists/${userPlaylistId()}`, 'GET /playlists/:id (auth)', 'hot', c.headers)],
  [
    4,
    (c) => {
      const id = trackId();
      send('PUT', `/me/likes/tracks/${id}`, null, 'PUT /me/likes/tracks/:id', 'write', c.headers);
    },
  ],
  [
    2,
    (c) =>
      send(
        'DELETE',
        `/me/likes/tracks/${trackId()}`,
        null,
        'DELETE /me/likes/tracks/:id',
        'write',
        c.headers,
      ),
  ],
  [
    2,
    (c) =>
      send(
        'POST',
        `/playlists/${uid('pl', c.user.n)}/tracks`,
        { trackIds: [trackId()] },
        'POST /playlists/:id/tracks',
        'write',
        c.headers,
      ),
  ],
  [
    3 * SEARCH_WEIGHT,
    (c) =>
      get(
        `/search?q=${encodeURIComponent(searchQuery())}`,
        'GET /search (auth)',
        'search',
        c.headers,
      ),
  ],
];

export function listener() {
  pick(listenerRoutes)(listenerHeaders());
}

/** Har bir marshrut uchun alohida metrika (handleSummary jadvali). */
export const ROUTE_NAMES = [
  'DELETE /me/likes/tracks/:id',
  'GET /albums/:id',
  'GET /albums/:id (auth)',
  'GET /artists/:id',
  'GET /artists/:id (auth)',
  'GET /artists/:id/top-tracks',
  'GET /charts',
  'GET /charts/:period',
  'GET /collections',
  'GET /genres',
  'GET /home',
  'GET /home (auth)',
  'GET /me',
  'GET /me/history',
  'GET /me/likes/tracks',
  'GET /me/playlists',
  'GET /player/entitlements',
  'GET /playlists/:id',
  'GET /playlists/:id (auth)',
  'GET /search',
  'GET /search (auth)',
  'GET /search/suggest',
  'GET /tracks/:id',
  'GET /tracks/:id (auth)',
  'GET /tracks/:id/stream',
  'POST /playlists/:id/tracks',
  'POST /plays',
  'PUT /me/likes/tracks/:id',
];
