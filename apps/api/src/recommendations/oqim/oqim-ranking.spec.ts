import {
  OQIM_CONFIG_DEFAULT,
  OQIM_DEFAULT_SETTINGS,
  oqimCapabilities,
  oqimStartSchema,
  waveRoute,
  waveSettings,
  type OqimConfig,
  type OqimSettings,
} from '@zornavo/shared';
import {
  activeGroups,
  adaptationScore,
  applyDeltas,
  averageWeights,
  classify,
  feedbackDeltas,
  matchLanguages,
  pickWithRelax,
  seedDeltas,
  selectBatch,
  tempoInRange,
  type Candidate,
  type Scored,
} from './oqim-ranking';

const cfg: OqimConfig = { ...OQIM_CONFIG_DEFAULT, jitter: 0 };
let n = 0;
const cand = (over: Partial<Candidate> = {}): Candidate => ({
  id: `t${++n}`,
  primaryArtistId: 'a1',
  artistIds: ['a1'],
  genreId: 'g1',
  moodIds: [],
  moodSlugs: [],
  activities: [],
  language: 'uz',
  features: null,
  heard: false,
  sources: { popular: { rank: 0, size: 10 } },
  ...over,
});
const settings = (over: Partial<OqimSettings> = {}): OqimSettings => ({
  ...OQIM_DEFAULT_SETTINGS,
  ...over,
});
const zero = () => 0;

describe('oqim reyting', () => {
  it('tempo: yarim/ikki baravar xatosi kechiriladi', () => {
    expect(tempoInRange(65, [115, 190])).toBe(true);
    expect(tempoInRange(240, [100, 130])).toBe(true);
    expect(tempoInRange(90, [115, 140])).toBe(false);
  });

  it("faoliyat: teg → mos, xususiyat oralig'i → mos/mos emas, ma'lumot yo'q → noma'lum", () => {
    const s = settings({ activity: 'workout' });
    const g = activeGroups(s, cfg);
    expect(g).toEqual(['activity']);
    expect(classify(cand({ activities: ['workout'] }), s, cfg, g).activity).toBe('match');
    expect(classify(cand({ moodSlugs: ['sport'] }), s, cfg, g).activity).toBe('match');
    expect(
      classify(
        cand({ features: { tempoBpm: 150, energy: 0.9, instrumentalHint: null } }),
        s,
        cfg,
        g,
      ).activity,
    ).toBe('match');
    expect(
      classify(cand({ features: { tempoBpm: 70, energy: 0.1, instrumentalHint: null } }), s, cfg, g)
        .activity,
    ).toBe('mismatch');
    expect(classify(cand(), s, cfg, g).activity).toBe('unknown');
  });

  it("til guruhlari: uz/ru/xorijiy/so'zsiz", () => {
    expect(matchLanguages(cand({ language: 'ru' }), ['ru'], cfg)).toBe('match');
    expect(matchLanguages(cand({ language: 'uz' }), ['ru'], cfg)).toBe('mismatch');
    expect(matchLanguages(cand({ language: 'en' }), ['foreign'], cfg)).toBe('match');
    expect(matchLanguages(cand({ language: 'zxx' }), ['instrumental'], cfg)).toBe('match');
    expect(
      matchLanguages(
        cand({ language: null, features: { tempoBpm: null, energy: null, instrumentalHint: 0.9 } }),
        ['instrumental'],
        cfg,
      ),
    ).toBe('match');
    expect(matchLanguages(cand({ language: null }), ['uz'], cfg)).toBe('unknown');
  });

  it('kashfiyot: eshitilganlar chiqariladi (familiarity guruhi)', () => {
    const s = settings({ familiarity: 'discover' });
    expect(activeGroups(s, cfg)).toContain('familiarity');
    expect(classify(cand({ heard: true }), s, cfg, ['familiarity']).familiarity).toBe('mismatch');
  });

  it("xilma-xillik: bir artistdan N tadan ko'p emas va ketma-ket bir artist yo'q", () => {
    const items: Scored[] = [
      ...[5, 4, 3, 2].map((score) => ({ c: cand({ primaryArtistId: 'A' }), score, matches: {} })),
      ...[1.5, 1].map((score) => ({ c: cand({ primaryArtistId: 'B' }), score, matches: {} })),
    ];
    const out = selectBatch(items, 6, 2, 'A');
    const artists = out.map((x) => x.c.primaryArtistId);
    expect(artists[0]).toBe('B'); // oldingi to'plam A bilan tugagan
    for (let i = 1; i < artists.length; i++) expect(artists[i]).not.toBe(artists[i - 1]);
    expect(artists.filter((a) => a === 'A').length).toBeLessThanOrEqual(2);
  });

  it("moslashuv: dislike artist og'irligini tushiradi, like ko'taradi; keyingi tanlov o'zgaradi", () => {
    const a = cand({ primaryArtistId: 'A', sources: { popular: { rank: 0, size: 4 } } });
    const b = cand({ primaryArtistId: 'B', sources: { popular: { rank: 2, size: 4 } } });
    const before = pickWithRelax(
      [a, b],
      settings(),
      { ...cfg, maxPerArtistPerBatch: 1 },
      {},
      { limit: 1, lastArtistId: null, random: zero },
    );
    expect(before.picked[0].c.primaryArtistId).toBe('A');
    let w = applyDeltas({}, feedbackDeltas('dislike', false, a, cfg), cfg.weightDecay);
    expect(w['a:A']).toBeLessThan(0);
    const after = pickWithRelax([a, b], settings(), cfg, w, {
      limit: 1,
      lastArtistId: null,
      random: zero,
    });
    expect(after.picked[0].c.primaryArtistId).toBe('B');
    w = applyDeltas(w, feedbackDeltas('like', false, b, cfg), cfg.weightDecay);
    expect(adaptationScore(b, w)).toBeGreaterThan(adaptationScore(a, w));
  });

  it("erta skip oddiy skipdan kuchliroq salbiy; og'irliklar so'nadi", () => {
    const c = cand({ primaryArtistId: 'A' });
    expect(feedbackDeltas('skip', true, c, cfg)['a:A']).toBeLessThan(
      feedbackDeltas('skip', false, c, cfg)['a:A'],
    );
    const w = applyDeltas({ 'a:X': 1 }, {}, 0.5);
    expect(w['a:X']).toBe(0.5);
  });

  it("mos trek yetmasa filtrlar relaxOrder tartibida bo'shatiladi", () => {
    const pool = [
      cand({ language: 'uz' }),
      cand({ language: 'uz', primaryArtistId: 'a2' }),
      cand({ language: 'uz', primaryArtistId: 'a3' }),
    ];
    const r = pickWithRelax(
      pool,
      settings({ languages: ['ru'] }),
      cfg,
      {},
      { limit: 3, lastArtistId: null, random: zero },
    );
    expect(r.relaxed).toEqual(['language']);
    expect(r.picked).toHaveLength(3);
    const strict = pickWithRelax(
      pool,
      settings({ languages: ['uz'] }),
      cfg,
      {},
      { limit: 3, lastArtistId: null, random: zero },
    );
    expect(strict.relaxed).toEqual([]);
  });

  it('kirish rejimlari: premium / tuning_premium / all', () => {
    expect(oqimCapabilities('premium', false)).toEqual({ oqimCanPlay: false, oqimCanTune: false });
    expect(oqimCapabilities('tuning_premium', false)).toEqual({
      oqimCanPlay: true,
      oqimCanTune: false,
    });
    expect(oqimCapabilities('all', false)).toEqual({ oqimCanPlay: true, oqimCanTune: true });
    expect(oqimCapabilities('premium', true)).toEqual({ oqimCanPlay: true, oqimCanTune: true });
  });

  it("urug' trek: artist/janr/kayfiyat/bucket og'irliklari; o'xshash nomzod birinchi", () => {
    const seed = cand({
      primaryArtistId: 'S',
      artistIds: ['S', 'F'],
      genreId: 'gs',
      moodIds: ['m1'],
      features: { tempoBpm: 75, energy: 0.25, instrumentalHint: null },
    });
    const w = seedDeltas(seed, cfg);
    expect(w).toEqual({
      'a:S': cfg.seed.artist,
      'a:F': cfg.seed.artist / 2,
      'g:gs': cfg.seed.genre,
      'm:m1': cfg.seed.mood,
      'e:1': cfg.seed.bucket,
      't:3': cfg.seed.bucket,
    });
    // Boshqa artist, lekin o'xshash janr + tempo/energiya — begona trekdan yuqori; urug' artisti eng yuqori.
    const sameArtist = cand({
      primaryArtistId: 'S',
      genreId: 'gx',
      sources: { popular: { rank: 9, size: 10 } },
    });
    const alike = cand({
      primaryArtistId: 'Y',
      genreId: 'gs',
      features: { tempoBpm: 70, energy: 0.3, instrumentalHint: null },
      sources: { popular: { rank: 5, size: 10 } },
    });
    const other = cand({
      primaryArtistId: 'Z',
      genreId: 'gz',
      features: { tempoBpm: 150, energy: 0.9, instrumentalHint: null },
      sources: { popular: { rank: 0, size: 10 } },
    });
    const r = pickWithRelax([other, alike, sameArtist], settings(), cfg, w, {
      limit: 3,
      lastArtistId: null,
      random: zero,
    });
    expect(r.picked.map((p) => p.c.primaryArtistId)).toEqual(['S', 'Y', 'Z']);
    // Nol og'irlikli sozlama — hech narsa qo'shilmaydi.
    expect(seedDeltas(seed, { ...cfg, seed: { artist: 0, genre: 0, mood: 0, bucket: 0 } })).toEqual(
      {},
    );
  });
});

describe("to'lqin: urug'lar va marshrut", () => {
  it("averageWeights: albom treklari o'rtachasi — umumiy kalit to'liq, kam uchraydigani ulushiga mos", () => {
    expect(averageWeights([])).toEqual({});
    expect(
      averageWeights([
        { 'a:X': 2, 'g:P': 0.8 },
        { 'a:X': 2, 'g:Q': 0.8 },
      ]),
    ).toEqual({ 'a:X': 2, 'g:P': 0.4, 'g:Q': 0.4 });
  });

  it("oqimStartSchema: ko'pi bilan bitta urug' (trek | artist | albom)", () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(oqimStartSchema.safeParse({}).success).toBe(true);
    expect(oqimStartSchema.safeParse({ seedArtistId: id }).success).toBe(true);
    expect(oqimStartSchema.safeParse({ seedAlbumId: id }).success).toBe(true);
    expect(oqimStartSchema.safeParse({ seedTrackId: id, seedAlbumId: id }).success).toBe(false);
    expect(oqimStartSchema.safeParse({ seedArtistId: 'x' }).success).toBe(false);
  });

  it('waveRoute: mehmon — login; oqim huquqi — oqim; aks holda bepul radio', () => {
    expect(waveRoute({ authed: false, canPlay: true })).toBe('login');
    expect(waveRoute({ authed: true, canPlay: true })).toBe('oqim');
    expect(waveRoute({ authed: true, canPlay: false })).toBe('radio');
    // Rejimlar bo'yicha: premium (bepul) → radio; tuning_premium (bepul) → oqim, sozlashsiz; Premium → oqim + sozlash.
    const free = (mode: 'premium' | 'tuning_premium' | 'all') => oqimCapabilities(mode, false);
    expect(waveRoute({ authed: true, canPlay: free('premium').oqimCanPlay })).toBe('radio');
    expect(waveRoute({ authed: true, canPlay: free('tuning_premium').oqimCanPlay })).toBe('oqim');
    const tuned: OqimSettings = { ...OQIM_DEFAULT_SETTINGS, moods: ['calm'] };
    expect(waveSettings(free('tuning_premium').oqimCanTune, tuned)).toEqual(OQIM_DEFAULT_SETTINGS);
    expect(waveSettings(oqimCapabilities('premium', true).oqimCanTune, tuned)).toEqual(tuned);
  });
});
