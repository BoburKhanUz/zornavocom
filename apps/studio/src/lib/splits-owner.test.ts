import { describe, expect, it } from 'vitest';
import { studioContextSchema } from '@zornavo/shared';
import { canEditSplits } from './permissions';
import { mockGapsApi } from './mock-api-gaps';
import { mid, mockContext } from './mock-data';

const rel = (labelId: string | null, artistId = 'art-1') => ({
  publisherLabel: labelId ? { id: labelId, name: 'L' } : null,
  primaryArtist: { id: artistId, name: 'A' },
});
const base = { artist: null, label: null };

/** Daromad bo'linishi: faqat huquq egasining egasi (API `canControlRevenue`, 403 SPLIT_OWNER_REQUIRED). */
describe('canEditSplits', () => {
  it('leybl relizi — faqat shu leybl egasi', () => {
    expect(
      canEditSplits({ ...base, labels: [{ id: 'lbl', name: 'L', role: 'owner' }] }, rel('lbl')),
    ).toBe(true);
    expect(
      canEditSplits({ ...base, labels: [{ id: 'lbl', name: 'L', role: 'manager' }] }, rel('lbl')),
    ).toBe(false);
    expect(
      canEditSplits({ ...base, labels: [{ id: 'other', name: 'O', role: 'owner' }] }, rel('lbl')),
    ).toBe(false);
    // Leyblda bo'lmagan san'atkor (artist rejimi, leybl nashr qilgan reliz).
    expect(
      canEditSplits(
        { ...base, artists: [{ id: 'art-1', name: 'A', role: 'owner' }], labels: [] },
        rel('lbl'),
      ),
    ).toBe(false);
  });

  it('artist relizi — profil egasi, menejer emas', () => {
    expect(
      canEditSplits(
        { ...base, artists: [{ id: 'art-1', name: 'A', role: 'owner' }], labels: [] },
        rel(null),
      ),
    ).toBe(true);
    expect(
      canEditSplits(
        { ...base, artists: [{ id: 'art-1', name: 'A', role: 'manager' }], labels: [] },
        rel(null),
      ),
    ).toBe(false);
  });

  it("eski kontekst (rollar ro'yxatisiz) — o'z artist profili ruxsat, API baribir tekshiradi", () => {
    const artist = { id: 'art-1', name: 'A', verified: true, labels: [] };
    expect(canEditSplits({ artist, label: null }, rel(null))).toBe(true);
    expect(
      canEditSplits(
        { artist: null, label: { id: 'lbl', name: 'L', role: 'owner', verified: true } },
        rel('lbl'),
      ),
    ).toBe(true);
  });

  it('API javobidagi artists/labels sxemadan o‘tadi (avval strip qilinardi)', () => {
    const parsed = studioContextSchema.parse({
      artist: null,
      label: null,
      application: null,
      totpEnabled: false,
      artists: [{ id: 'a', name: 'A', role: 'manager' }],
      labels: [{ id: 'l', name: 'L', role: 'viewer' }],
    });
    expect(parsed.artists?.[0]?.role).toBe('manager');
    expect(parsed.labels?.[0]?.role).toBe('viewer');
    expect(studioContextSchema.safeParse(mockContext('both', false)).success).toBe(true);
  });

  it('mock: huquq egasi bo‘lmasa 403 SPLIT_OWNER_REQUIRED', async () => {
    const api = mockGapsApi(() => 'label_viewer');
    const r = await api.getRelease(mid(2));
    const track = r.tracks[0]!.id;
    await expect(
      api.saveSplits(r.id, track, [
        { holderType: 'artist', artistId: r.primaryArtist.id, shareBps: 10000 },
      ]),
    ).rejects.toMatchObject({ status: 403, code: 'SPLIT_OWNER_REQUIRED' });
  });
});
