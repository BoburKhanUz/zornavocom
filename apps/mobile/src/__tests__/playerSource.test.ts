import { playerSource } from '@/components/player/playerSource';

const base = { waveSeed: null, playSource: null, source: null, trackTitle: 'Ona' } as const;

describe('pleyer tepasi: nimadan ijro etilyapti', () => {
  it("to'lqin — turi va urug' nomi", () => {
    const seed = (type: 'track' | 'artist' | 'album') =>
      playerSource({
        ...base,
        playSource: 'oqim',
        source: "To'lqin: X",
        waveSeed: { type, id: '1', title: 'X' },
      });
    expect(seed('track')).toEqual({ kind: 'player.waveByTrack', title: '«X»' });
    expect(seed('artist').kind).toBe('player.waveByArtist');
    expect(seed('album').kind).toBe('player.waveByAlbum');
  });
  it("albom, pleylist, artist, qidiruv — turi ko'rsatiladi; qolganida faqat nomi", () => {
    const of = (playSource: 'album' | 'playlist' | 'artist' | 'search' | 'chart') =>
      playerSource({ ...base, playSource, source: 'Y' });
    expect(of('album')).toEqual({ kind: 'player.fromAlbum', title: 'Y' });
    expect(of('playlist').kind).toBe('player.fromPlaylist');
    expect(of('artist').kind).toBe('player.fromArtist');
    expect(of('search').kind).toBe('player.fromSearch');
    expect(of('chart')).toEqual({ kind: null, title: 'Y' });
  });
  it('bitta trek yoki manbasiz — nom takrorlanmaydi', () => {
    expect(playerSource(base)).toEqual({ kind: null, title: null });
    expect(playerSource({ ...base, source: 'Ona' })).toEqual({ kind: null, title: null });
  });
});
