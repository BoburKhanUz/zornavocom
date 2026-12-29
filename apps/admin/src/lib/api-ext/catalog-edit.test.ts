import { describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@zornavo/panel-ui';
import type { ReleaseDetail } from '@zornavo/shared';
import { formFromRelease, releasePatch, saveWhenCoverReady } from './catalog-edit';

const err = (code: string) => new ApiRequestError(409, code, code);

describe('saveWhenCoverReady', () => {
  it('muqova tayyor bo‘lguncha qayta uriniladi', async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(err('COVER_NOT_READY'))
      .mockRejectedValueOnce(err('COVER_NOT_READY'))
      .mockResolvedValue('ok');
    const onWait = vi.fn();
    await expect(saveWhenCoverReady(save, { delayMs: 0, onWait })).resolves.toBe('ok');
    expect(save).toHaveBeenCalledTimes(3);
    expect(onWait).toHaveBeenCalledTimes(2);
  });
  it('boshqa xato darhol chiqadi, kutish cheklangan', async () => {
    const bad = vi.fn().mockRejectedValue(err('INVALID_COVER_ASSET'));
    await expect(saveWhenCoverReady(bad, { delayMs: 0 })).rejects.toMatchObject({
      code: 'INVALID_COVER_ASSET',
    });
    expect(bad).toHaveBeenCalledTimes(1);
    const never = vi.fn().mockRejectedValue(err('COVER_NOT_READY'));
    await expect(saveWhenCoverReady(never, { delayMs: 0, attempts: 4 })).rejects.toMatchObject({
      code: 'COVER_NOT_READY',
    });
    expect(never).toHaveBeenCalledTimes(4);
  });
});

describe('releasePatch', () => {
  const was = formFromRelease({
    primaryArtist: { id: 'm', name: 'Asosiy' },
    publisherLabel: null,
    title: 'Bahor',
    type: 'single',
    genreId: 'g1',
    language: 'uz',
    releaseDate: '2026-01-01',
    copyrightLine: null,
    tracks: [
      {
        id: 'a',
        title: 'Bir',
        isrc: 'UZABC2600001',
        explicit: false,
        credits: [
          { role: 'performer', name: 'X' },
          { role: 'composer', name: 'Ali' },
          { role: 'composer', name: 'Vali' },
        ],
      },
      { id: 'b', title: 'Ikki', isrc: null, explicit: false, credits: [] },
    ],
  } as unknown as ReleaseDetail);

  it('o‘zgarmagan forma bo‘sh so‘rov beradi (ISRC chiziqchasi ham o‘zgarish emas)', () => {
    expect(was.tracks[0]!.composer).toBe('Ali, Vali');
    const now = structuredClone(was);
    now.tracks[0]!.isrc = 'uz-abc-26-00001';
    now.info.title = ' Bahor ';
    expect(releasePatch(was, now)).toEqual({});
  });
  it('faqat o‘zgargan maydonlar; bitta trek o‘zgarsa ham ro‘yxat to‘liq va tartibda', () => {
    const now = structuredClone(was);
    now.info.title = 'Yoz';
    now.info.date = '';
    now.tracks.reverse();
    now.tracks[1]!.composer = '';
    now.tracks[0]!.own = {
      artists: [
        { id: 'm', name: 'Asosiy', percent: '100' },
        { id: 'f1', name: 'Rayhon', percent: '0' },
      ],
    };
    expect(releasePatch(was, now, 'c1')).toEqual({
      title: 'Yoz',
      coverUploadId: 'c1',
      tracks: [
        { id: 'b', featuredArtistIds: ['f1'] },
        { id: 'a', composer: '' },
      ],
    });
  });
});
