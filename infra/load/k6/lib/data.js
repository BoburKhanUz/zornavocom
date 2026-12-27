// Seed bilan mos deterministik ID'lar va tanlash taqsimotlari (infra/load/seed/seed.sql).
import crypto from 'k6/crypto';

const SCALE = Number(__ENV.SCALE || 1);
export const COUNTS = {
  users: Math.floor(100000 * SCALE),
  artists: Math.floor(20000 * SCALE),
  albums: Math.floor(50000 * SCALE),
  tracks: Math.floor(200000 * SCALE),
  playlists: Math.floor(150000 * SCALE),
  editorial: 200,
};

/** seed.sql `zl_seed.uid(p, n)`: md5(p||n) → UUIDv4 ko'rinishi. */
export function uid(prefix, n) {
  const h = crypto.md5(`${prefix}${n}`, 'hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** seed.sql `zl_seed.h(k)`: md5 → [0,1) — seed'dagi tasodifiy xususiyatlarni (explicit, maxfiy pleylist) bilish uchun. */
export function h(k) {
  return parseInt(crypto.md5(k, 'hex').slice(0, 8), 16) / 4294967296;
}

/** Darajali (power-law) tanlash: 1 + floor(N * r^k) — kichik raqamlar (mashhur) ko'proq tanlanadi. */
const skewed = (n, k) => 1 + Math.floor(n * Math.pow(Math.random(), k));

/** Ko'rinadigan trek (seed: n % 211 == 0 — draft, albom k % 97 == 0 — olib tashlangan). */
export function trackIndex() {
  for (;;) {
    const n = skewed(COUNTS.tracks, 3);
    const album = Math.floor((n - 1) / 4) + 1;
    if (n % 211 !== 0 && album % 97 !== 0) return n;
  }
}
export const trackId = () => uid('t', trackIndex());
/** Explicit bo'lmagan trek (seed: h('ex'||n) < 0.08 — explicit). Stream uchun: 18+ filtri yoqilgan foydalanuvchi
 * (5%) explicit trekni ochmaydi — haqiqiy klient ham ularni ko'rsatmaydi, shuning uchun 403 kutilmaydi. */
export function cleanTrackId() {
  for (;;) {
    const n = trackIndex();
    if (h(`ex${n}`) >= 0.08) return uid('t', n);
  }
}
export function albumId() {
  for (;;) {
    const k = skewed(COUNTS.albums, 2);
    if (k % 97 !== 0) return uid('al', k);
  }
}
/** Artistlar: seed'da kichik raqamli artistlar ko'proq relizga ega (album_artist darajali). */
export const artistId = () => uid('a', skewed(Math.min(COUNTS.artists, 4000), 1.5));
/** Ommaviy foydalanuvchi pleylisti (seed: h('pv'||m) < 0.7 — public; maxfiylari begonaga 404). */
export function userPlaylistId() {
  for (;;) {
    const m = skewed(COUNTS.playlists, 1);
    if (h(`pv${m}`) < 0.7) return uid('pl', m);
  }
}
export const editorialId = () => uid('ed', 1 + Math.floor(Math.random() * COUNTS.editorial));

const WORDS = [
  'sevgi',
  'yurak',
  'bahor',
  'toshkent',
  'samarqand',
  'oydin',
  'kecha',
  'tong',
  'daryo',
  'orzu',
  'baxt',
  'navo',
  'bulbul',
  'shamol',
  'vatan',
  'osmon',
  'love',
  'night',
  'dance',
  'dream',
  'ritm',
  'sado',
  'lazgi',
  'andijon',
  'buxoro',
  'xorazm',
  'shahzoda',
  'yulduz',
  'sevara',
  'jasur',
  'sardor',
  'otabek',
  'malika',
  'rayhon',
  'umid',
  'hayot',
  'севги',
  'юрак',
  'karimova',
  'usmonov',
  'tursunov',
  "navro'z",
  "yomg'ir",
  "sog'inch",
];
const word = () => WORDS[Math.floor(Math.random() * WORDS.length)];
/** ~2000 xil so'rov (bitta so'z yoki ikki so'z) — kesh urilishi haddan tashqari yuqori bo'lmasligi uchun. */
export const searchQuery = () => (Math.random() < 0.4 ? `${word()} ${word()}` : word());
/** Avtoto'ldirish: so'z boshidan 2–5 belgi (foydalanuvchi yozayotgandek). */
export const suggestQuery = () => word().slice(0, 2 + Math.floor(Math.random() * 4));

/** Klient IP'si — Traefik (ishonchli proksi) bergan CF-Connecting-IP ni simulyatsiya qiladi: 10.x.x.x havzasi. */
export function ipFor(n) {
  return `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
}
export const randomIp = () => ipFor(1 + Math.floor(Math.random() * 1_000_000));

export function pick(weights) {
  const total = weights.reduce((s, [w]) => s + w, 0);
  let r = Math.random() * total;
  let last = weights[0][1];
  for (const [w, fn] of weights) {
    if (w <= 0) continue;
    last = fn;
    r -= w;
    if (r <= 0) return fn;
  }
  return last;
}

export function uuid4() {
  const b = new Uint8Array(crypto.randomBytes(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
