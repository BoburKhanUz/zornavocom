import type { PlaySource, WaveSeed } from '@zornavo/shared';

type SourceKind =
  | 'player.waveByTrack'
  | 'player.waveByArtist'
  | 'player.waveByAlbum'
  | 'player.fromAlbum'
  | 'player.fromPlaylist'
  | 'player.fromArtist'
  | 'player.fromSearch';

/** Pleyer tepasidagi ikki qator: nimadan ijro etilyapti (turi — i18n kaliti) va uning nomi. */
export interface PlayerSource {
  kind: SourceKind | null;
  /** `null` — nomi yo'q ("Hozir yangramoqda"). */
  title: string | null;
}

const WAVE_KIND = {
  track: 'player.waveByTrack',
  artist: 'player.waveByArtist',
  album: 'player.waveByAlbum',
} as const;

const KIND: { readonly [K in PlaySource]?: SourceKind } = {
  album: 'player.fromAlbum',
  playlist: 'player.fromPlaylist',
  artist: 'player.fromArtist',
  search: 'player.fromSearch',
};

/** Sof funksiya (testlanadi). Turi noaniq bo'lsa (chart, janr, "Yoqtirganlarim") faqat nomning o'zi yetarli. */
export function playerSource(i: {
  waveSeed: WaveSeed | null;
  playSource: PlaySource | null;
  source: string | null;
  trackTitle: string;
}): PlayerSource {
  if (i.waveSeed) return { kind: WAVE_KIND[i.waveSeed.type], title: `«${i.waveSeed.title}»` };
  // Trek sahifasidan bitta trek: nomi pastda bor — takrorlanmaydi.
  if (!i.source || (!i.playSource && i.source === i.trackTitle)) return { kind: null, title: null };
  return { kind: (i.playSource && KIND[i.playSource]) ?? null, title: i.source };
}
