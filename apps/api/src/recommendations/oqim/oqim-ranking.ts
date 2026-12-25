/**
 * Oqim reytingi — sof funksiyalar (DB/Redis'siz, unit testlanadi). Bosqichlar:
 *  1. `classify` — har nomzod har faol filtr guruhi bo'yicha: mos | noma'lum | mos emas;
 *  2. `scoreCandidate` — manba ulushlari (xarakter) + sessiya moslashuv og'irliklari − noma'lum jarimasi + jitter;
 *  3. `selectBatch` — xilma-xillik: bitta artistdan ko'pi bilan N, bir artist ketma-ket ikki marta emas;
 *  4. `pickWithRelax` — mos nomzod yetmasa filtrlar `relaxOrder` tartibida bo'shatiladi;
 *  5. `feedbackDeltas` — fikr-mulohazadan og'irlik o'zgarishlari (artist/janr/kayfiyat/xususiyat-bucket);
 *  6. `seedDeltas` — "Shu trekdan to'lqin": urug' trekdan sessiya boshidagi og'irliklar.
 * Barcha koeffitsientlar `OqimConfig` (settings `oqim_config`) dan keladi.
 */
import type {
  OqimActivity,
  OqimConfig,
  OqimFeedbackKind,
  OqimFilterGroup,
  OqimMood,
  OqimProfile,
  OqimSettings,
  OqimSource,
} from '@zornavo/shared';

export interface CandidateFeatures {
  tempoBpm: number | null;
  energy: number | null;
  instrumentalHint: number | null;
}

export interface Candidate {
  id: string;
  /** Asosiy ijrochi (xilma-xillik va og'irlik shu bo'yicha). */
  primaryArtistId: string;
  artistIds: string[];
  genreId: string | null;
  moodIds: string[];
  moodSlugs: string[];
  activities: string[];
  language: string | null;
  features: CandidateFeatures | null;
  /** Foydalanuvchi oxirgi `excludeHeardDays` kunda eshitganmi (discover filtri). */
  heard: boolean;
  /** Manba → o'rni (0 — eng yaxshi) va manba hajmi. */
  sources: Partial<Record<OqimSource, { rank: number; size: number }>>;
}

export type Match = 'match' | 'unknown' | 'mismatch';
export type Weights = Record<string, number>;

/** Faol filtr guruhlari (sozlamada tanlanganlari). `familiarity` — faqat "eshitilganlarni chiqarish" bo'lsa. */
export function activeGroups(s: OqimSettings, cfg: OqimConfig): OqimFilterGroup[] {
  const out: OqimFilterGroup[] = [];
  if (s.activity) out.push('activity');
  if (s.moods.length) out.push('mood');
  if (s.languages.length) out.push('language');
  if (cfg.familiarity[s.familiarity].excludeHeardDays > 0) out.push('familiarity');
  return out;
}

/** BPM tahlili ko'pincha 2× xato qiladi — yarim/ikki baravar qiymat ham oraliqqa tushsa mos deb olinadi. */
export function tempoInRange(bpm: number, [lo, hi]: [number, number]): boolean {
  return [bpm, bpm * 2, bpm / 2].some((x) => x >= lo && x <= hi);
}

/** Xususiyatlar profilga mosmi: null — o'lchab bo'lmaydi (xususiyat yo'q). */
export function featuresMatch(f: CandidateFeatures | null, p: OqimProfile): boolean | null {
  if (!f) return null;
  const checks: boolean[] = [];
  if (p.energy && f.energy !== null)
    checks.push(f.energy >= p.energy[0] && f.energy <= p.energy[1]);
  if (p.tempo && f.tempoBpm !== null) checks.push(tempoInRange(f.tempoBpm, p.tempo));
  if (!checks.length) return null;
  return checks.every(Boolean);
}

function profileMatch(c: Candidate, p: OqimProfile, tag?: string): Match {
  if ((tag && c.activities.includes(tag)) || c.moodSlugs.some((s) => p.moodSlugs.includes(s)))
    return 'match';
  const f = featuresMatch(c.features, p);
  if (f === null) return 'unknown';
  return f ? 'match' : 'mismatch';
}

export function matchActivity(c: Candidate, a: OqimActivity, cfg: OqimConfig): Match {
  return profileMatch(c, cfg.activities[a], a);
}

/** Kayfiyatlar — YOKI: birortasi mos bo'lsa yetarli. */
export function matchMoods(c: Candidate, moods: OqimMood[], cfg: OqimConfig): Match {
  let unknown = false;
  for (const m of moods) {
    const r = profileMatch(c, cfg.moods[m]);
    if (r === 'match') return 'match';
    if (r === 'unknown') unknown = true;
  }
  return unknown ? 'unknown' : 'mismatch';
}

export function isInstrumental(c: Candidate, cfg: OqimConfig): boolean | null {
  if (c.language && cfg.languages.instrumentalCodes.includes(c.language)) return true;
  const h = c.features?.instrumentalHint ?? null;
  if (h !== null && h >= cfg.languages.instrumentalHintMin) return true;
  if (c.language) return false;
  return h === null ? null : false;
}

export function matchLanguages(
  c: Candidate,
  langs: OqimSettings['languages'],
  cfg: OqimConfig,
): Match {
  const L = cfg.languages;
  let unknown = false;
  for (const g of langs) {
    if (g === 'instrumental') {
      const r = isInstrumental(c, cfg);
      if (r === true) return 'match';
      if (r === null) unknown = true;
      continue;
    }
    if (!c.language) {
      unknown = true;
      continue;
    }
    const lang = c.language;
    if (g === 'uz' && L.uz.includes(lang)) return 'match';
    if (g === 'ru' && L.ru.includes(lang)) return 'match';
    if (
      g === 'foreign' &&
      !L.uz.includes(lang) &&
      !L.ru.includes(lang) &&
      !L.instrumentalCodes.includes(lang)
    )
      return 'match';
  }
  return unknown ? 'unknown' : 'mismatch';
}

export function classify(
  c: Candidate,
  s: OqimSettings,
  cfg: OqimConfig,
  groups: readonly OqimFilterGroup[],
): Partial<Record<OqimFilterGroup, Match>> {
  const out: Partial<Record<OqimFilterGroup, Match>> = {};
  for (const g of groups) {
    if (g === 'activity' && s.activity) out.activity = matchActivity(c, s.activity, cfg);
    else if (g === 'mood') out.mood = matchMoods(c, s.moods, cfg);
    else if (g === 'language') out.language = matchLanguages(c, s.languages, cfg);
    else if (g === 'familiarity') out.familiarity = c.heard ? 'mismatch' : 'match';
  }
  return out;
}

/** Xususiyat "bucket"lari (moslashuv kalitlari): energiya beshdan bir, tempo 20 BPM oraliq. */
export function featureBuckets(f: CandidateFeatures | null): string[] {
  if (!f) return [];
  const out: string[] = [];
  if (f.energy !== null) out.push(`e:${Math.min(4, Math.floor(f.energy * 5))}`);
  if (f.tempoBpm !== null)
    out.push(`t:${Math.floor(Math.min(220, Math.max(40, f.tempoBpm)) / 20)}`);
  return out;
}

/** Moslashuv kalitlari: `a:<artist>`, `g:<genre>`, `m:<mood>`, `e:<n>`, `t:<n>`. */
export function weightKeys(
  c: Pick<Candidate, 'primaryArtistId' | 'genreId' | 'moodIds' | 'features'>,
): { artist: string[]; genre: string[]; mood: string[]; bucket: string[] } {
  return {
    artist: c.primaryArtistId ? [`a:${c.primaryArtistId}`] : [],
    genre: c.genreId ? [`g:${c.genreId}`] : [],
    mood: c.moodIds.map((m) => `m:${m}`),
    bucket: featureBuckets(c.features),
  };
}

export function adaptationScore(c: Candidate, w: Weights): number {
  const k = weightKeys(c);
  const get = (key: string) => w[key] ?? 0;
  const mean = (keys: string[]) =>
    keys.length ? keys.reduce((s, x) => s + get(x), 0) / keys.length : 0;
  // Qo'shimcha ijrochilar (feat.) — yarim og'irlik.
  const feat = c.artistIds.filter((a) => a !== c.primaryArtistId).map((a) => get(`a:${a}`) * 0.5);
  return (
    get(k.artist[0] ?? '') +
    (feat.length ? feat.reduce((s, x) => s + x, 0) / feat.length : 0) +
    mean(k.genre) +
    mean(k.mood) +
    mean(k.bucket)
  );
}

/** Manba ulushlari bo'yicha bazaviy ball: har manbada o'rin pasaygan sari kamayadi (1 → ~0.2). */
export function baseScore(c: Candidate, mix: Record<OqimSource, number>): number {
  let s = 0;
  for (const [src, r] of Object.entries(c.sources) as [
    OqimSource,
    { rank: number; size: number },
  ][]) {
    const share = mix[src] ?? 0;
    if (share <= 0) continue;
    s += share * (1 / (1 + (4 * r.rank) / Math.max(1, r.size)));
  }
  return s;
}

export interface Scored {
  c: Candidate;
  score: number;
  matches: Partial<Record<OqimFilterGroup, Match>>;
}

export function scoreCandidate(
  c: Candidate,
  s: OqimSettings,
  cfg: OqimConfig,
  w: Weights,
  groups: readonly OqimFilterGroup[],
  random: () => number,
): Scored {
  const matches = classify(c, s, cfg, groups);
  const unknown = Object.values(matches).filter((m) => m === 'unknown').length;
  const score =
    baseScore(c, cfg.familiarity[s.familiarity].sources) +
    cfg.adaptationStrength * adaptationScore(c, w) -
    cfg.unknownPenalty * unknown +
    cfg.jitter * random();
  return { c, score, matches };
}

/**
 * Xilma-xil tanlov: ball bo'yicha, bitta artistdan `maxPerArtist` dan ko'p emas, ketma-ket bir artist emas
 * (`lastArtistId` — oldingi to'plamning oxirgi treki; boshqa artist qolmasa yumshatiladi). Artist chegarasi qat'iy.
 */
export function selectBatch(
  items: Scored[],
  limit: number,
  maxPerArtist: number,
  lastArtistId: string | null,
): Scored[] {
  const rest = [...items].sort((a, b) => b.score - a.score || (a.c.id < b.c.id ? -1 : 1));
  const out: Scored[] = [];
  const per = new Map<string, number>();
  let prev = lastArtistId;
  while (out.length < limit) {
    const fits = (x: Scored) => (per.get(x.c.primaryArtistId) ?? 0) < maxPerArtist;
    let i = rest.findIndex((x) => x.c.primaryArtistId !== prev && fits(x));
    // Filtrga faqat bitta artist mos kelsa — ketma-ketlik qoidasi yumshatiladi (filtr mosligi muhimroq).
    if (i < 0) i = rest.findIndex(fits);
    if (i < 0) break;
    const [x] = rest.splice(i, 1);
    out.push(x);
    per.set(x.c.primaryArtistId, (per.get(x.c.primaryArtistId) ?? 0) + 1);
    prev = x.c.primaryArtistId;
  }
  return out;
}

/**
 * Filtrlar bilan tanlov; `minMatches` (yoki `limit`, qaysi kichik) yetmasa `relaxOrder` bo'yicha guruhlar
 * birin-ketin bo'shatiladi. Qaytaradi: tanlangan + bo'shatilgan guruhlar.
 */
export function pickWithRelax(
  candidates: Candidate[],
  s: OqimSettings,
  cfg: OqimConfig,
  w: Weights,
  opts: { limit: number; lastArtistId: string | null; random?: () => number },
): { picked: Scored[]; relaxed: OqimFilterGroup[] } {
  const random = opts.random ?? Math.random;
  const groups = activeGroups(s, cfg);
  const order = [
    ...cfg.relaxOrder.filter((g) => groups.includes(g)),
    ...groups.filter((g) => !cfg.relaxOrder.includes(g)),
  ];
  const need = Math.min(opts.limit, cfg.minMatches);
  // Ball bir marta (barcha guruhlar bilan) — bo'shatilgan guruhning "noma'lum" jarimasi ham olib tashlanadi.
  let best: { picked: Scored[]; relaxed: OqimFilterGroup[] } = { picked: [], relaxed: [] };
  for (let level = 0; level <= order.length; level++) {
    const relaxed = order.slice(0, level);
    const active = groups.filter((g) => !relaxed.includes(g));
    const scored = candidates
      .map((c) => scoreCandidate(c, s, cfg, w, active, random))
      .filter((x) => !Object.values(x.matches).includes('mismatch'));
    const picked = selectBatch(scored, opts.limit, cfg.maxPerArtistPerBatch, opts.lastArtistId);
    if (picked.length >= need || level === order.length) {
      // Oxirgi daraja ham yetmasa — eng ko'p bergan daraja.
      if (picked.length >= need || picked.length > best.picked.length) best = { picked, relaxed };
      break;
    }
    if (picked.length > best.picked.length) best = { picked, relaxed };
  }
  return best;
}

/** Fikr-mulohaza → og'irlik o'zgarishlari (kalit → delta). */
export function feedbackDeltas(
  kind: OqimFeedbackKind,
  earlySkip: boolean,
  c: Pick<Candidate, 'primaryArtistId' | 'genreId' | 'moodIds' | 'features'>,
  cfg: OqimConfig,
): Weights {
  const f =
    kind === 'like'
      ? cfg.feedback.like
      : kind === 'complete'
        ? cfg.feedback.complete
        : kind === 'dislike'
          ? cfg.feedback.dislike
          : kind === 'less_like_this'
            ? cfg.feedback.lessLikeThis
            : earlySkip
              ? cfg.feedback.earlySkip
              : cfg.feedback.skip;
  return deltasFor(c, f);
}

type DeltaKeys = Pick<Candidate, 'primaryArtistId' | 'genreId' | 'moodIds' | 'features'>;

function deltasFor(
  c: DeltaKeys,
  f: { artist: number; genre: number; mood: number; bucket: number },
  extraArtistIds: string[] = [],
): Weights {
  const k = weightKeys(c);
  const out: Weights = {};
  const add = (keys: string[], v: number) => {
    for (const key of keys) out[key] = (out[key] ?? 0) + v;
  };
  add(k.artist, f.artist);
  add(
    extraArtistIds.filter((a) => a !== c.primaryArtistId).map((a) => `a:${a}`),
    f.artist / 2,
  );
  add(k.genre, f.genre);
  add(k.mood, f.mood);
  add(k.bucket, f.bucket);
  return out;
}

/**
 * Urug' trek → boshlang'ich og'irliklar (`oqim_config.seed`): asosiy ijrochi to'liq, feat. ijrochilar yarim og'irlik,
 * janr, kayfiyat teglari va tempo/energiya bucket'lari. Keyingi fikr-mulohaza bularni odatdagidek so'ndiradi.
 */
export function seedDeltas(c: DeltaKeys & Pick<Candidate, 'artistIds'>, cfg: OqimConfig): Weights {
  return applyDeltas({}, deltasFor(c, cfg.seed, c.artistIds), 1);
}

/**
 * Bir nechta urug' og'irliklarining o'rtachasi ("Albomdan to'lqin": albom treklari). Hamma trekda bor kalit —
 * to'liq og'irlik, kam uchraydigani — ulushiga mos.
 */
export function averageWeights(list: Weights[]): Weights {
  if (!list.length) return {};
  const sum: Weights = {};
  for (const w of list) for (const [k, v] of Object.entries(w)) sum[k] = (sum[k] ?? 0) + v;
  for (const k of Object.keys(sum)) sum[k] = sum[k] / list.length;
  return applyDeltas({}, sum, 1);
}

/** Yangi og'irliklar: eskilari `decay` bilan so'nadi, deltalar qo'shiladi; |w| ≤ 10, ~0 lar tashlanadi. */
export function applyDeltas(w: Weights, deltas: Weights, decay: number): Weights {
  const out: Weights = {};
  for (const [k, v] of Object.entries(w)) out[k] = v * decay;
  for (const [k, d] of Object.entries(deltas)) out[k] = (out[k] ?? 0) + d;
  for (const k of Object.keys(out)) {
    out[k] = Math.max(-10, Math.min(10, Math.round(out[k] * 1000) / 1000));
    if (Math.abs(out[k]) < 0.005) delete out[k];
  }
  return out;
}
