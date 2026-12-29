/** I-5: qoralama serverga to'liq saqlanadi va "Davom ettirish" uni to'liq tiklaydi. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { ReleaseDetail } from '@zornavo/shared';
import { draftFromState, stateFromRelease } from '@/components/release-wizard';
import { draftPatchBody, forgetTrackIds, rememberTrackIds, serverTrackId } from './draft-sync';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

const REL = '11111111-1111-4111-8111-111111111111';
const COVER = '22222222-2222-4222-8222-222222222222';
const AUDIO = '33333333-3333-4333-8333-333333333333';
const GENRE = '44444444-4444-4444-8444-444444444444';
const TRACK = '55555555-5555-4555-8555-555555555555';

const wizard = () => ({
  id: 'draft_abc',
  type: 'single' as const,
  artistId: '66666666-6666-4666-8666-666666666666',
  publisherLabelId: null,
  title: ' Bahor ',
  genreId: GENRE,
  secondaryGenreId: '',
  language: 'ru' as const,
  copyrightLine: '℗ 2026 Bahor',
  upc: '12345',
  cover: { uploadId: COVER, previewUrl: 'blob:x', width: 3000, height: 3000, name: 'c.jpg' },
  tracks: [
    {
      localId: 'loc1',
      title: 'Bahor',
      version: '',
      explicit: true,
      isrc: 'UZ-ABC-26-0',
      language: 'ru' as const,
      credits: [
        { role: 'composer' as const, name: 'Ali' },
        { role: 'lyricist' as const, name: ' ' },
      ],
      uploadId: AUDIO,
      fileName: 'a.mp3',
      size: 1,
      durationSec: 201,
      moodIds: [],
      activities: [],
    },
    {
      localId: 'loc2',
      title: '',
      version: '',
      explicit: false,
      isrc: '',
      language: 'uz' as const,
      credits: [],
      uploadId: null,
      fileName: 'b.mp3',
      size: 1,
      durationSec: null,
      moodIds: [],
      activities: [],
    },
  ],
  scheduleMode: 'asap' as const,
  releaseDate: '',
  agree: false,
});

describe('draftFromState + draftPatchBody (I-5)', () => {
  it('til, muqova, treklar (audio, til, mualliflar) PATCH tanasiga tushadi; chala qiymatlar tashlanadi', () => {
    const d = draftFromState(wizard(), null, '2026-12-23T00:00:00Z');
    const body = draftPatchBody(d, (l) => serverTrackId(REL, l));
    expect(body).toMatchObject({
      title: 'Bahor',
      genreId: GENRE,
      language: 'ru',
      coverUploadId: COVER,
      copyrightLine: '℗ 2026 Bahor',
    });
    expect(body).not.toHaveProperty('upc'); // 12345 — chala UPC
    expect(body.tracks).toEqual([
      {
        title: 'Bahor',
        audioUploadId: AUDIO,
        durationSec: 201,
        explicit: true,
        language: 'ru',
        credits: [{ role: 'composer', name: 'Ali' }],
        moodIds: [],
        activities: [],
      },
    ]);
  });

  it('ishtirokchi sanʼatkorlar avto-saqlashda tartibi bilan ketadi; asosiy sanʼatkor tushib qoladi', () => {
    const w = wizard();
    const [x, y] = [GENRE, COVER].map((id, i) => ({ id, name: `A${i}` }));
    const main = { id: w.artistId, name: 'Asosiy' };
    const s = { ...w, tracks: [{ ...w.tracks[0], featured: [y, main, x] }] };
    const body = draftPatchBody(draftFromState(s, null, 'x'), () => undefined);
    expect((body.tracks as object[])[0]).toMatchObject({ featuredArtistIds: [y.id, x.id] });
    // Hammasi olib tashlansa bo'sh ro'yxat ketadi; eski qoralamada maydon umuman yuborilmaydi
    const none = { ...w, tracks: [{ ...w.tracks[0], featured: [] }] };
    expect(
      (draftPatchBody(draftFromState(none, null, 'x'), () => undefined).tracks as object[])[0],
    ).toMatchObject({ featuredArtistIds: [] });
    expect(
      (draftPatchBody(draftFromState(w, null, 'x'), () => undefined).tracks as object[])[0],
    ).not.toHaveProperty('featuredArtistIds');
  });

  it("server trek id'lari eslab qolinadi — qayta saqlash treklarni qayta yaratmaydi; submitdan keyin tozalanadi", () => {
    rememberTrackIds(REL, [['loc1', TRACK]]);
    const body = draftPatchBody(draftFromState(wizard(), null, 'x'), (l) => serverTrackId(REL, l));
    expect((body.tracks as { id?: string; durationSec?: number }[])[0]).toMatchObject({
      id: TRACK,
    });
    expect((body.tracks as { durationSec?: number }[])[0]).not.toHaveProperty('durationSec');
    expect(serverTrackId('other-release', 'loc1')).toBeUndefined();
    expect(serverTrackId(REL, TRACK)).toBe(TRACK);
    forgetTrackIds(REL);
    expect(serverTrackId(REL, 'loc1')).toBeUndefined();
  });

  it('"Davom ettirish": serverdagi qoralama → wizard holati til, muqova va treklarni saqlaydi', () => {
    const r = {
      id: REL,
      type: 'single',
      title: 'Bahor',
      status: 'draft',
      editable: true,
      genreId: GENRE,
      language: 'ru',
      copyrightLine: '℗ 2026 Bahor',
      upc: null,
      releaseAt: null,
      releaseDate: null,
      primaryArtist: { id: wizard().artistId, name: 'A' },
      publisherLabel: null,
      cover: { uploadId: COVER, url: 'https://cdn/c.jpg' },
      tracks: [
        {
          id: TRACK,
          title: 'Bahor',
          version: null,
          explicit: true,
          isrc: null,
          language: 'ru',
          credits: [{ role: 'composer', name: 'Ali', artistId: null }],
          audio: { uploadId: AUDIO, fileName: 'a.mp3' },
          durationMs: 201000,
          moodIds: [],
          activities: [],
        },
      ],
    } as unknown as ReleaseDetail;
    const s = stateFromRelease(r);
    expect(s).toMatchObject({
      id: REL,
      language: 'ru',
      cover: { uploadId: COVER, previewUrl: 'https://cdn/c.jpg' },
      genreId: GENRE,
    });
    expect(s.tracks[0]).toMatchObject({
      localId: TRACK,
      uploadId: AUDIO,
      language: 'ru',
      explicit: true,
      credits: [{ role: 'composer', name: 'Ali' }],
    });
  });
});
