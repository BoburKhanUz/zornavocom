import type { Locale } from '@zornavo/shared';
import type { EntityData, EntityKind } from './ssr/loaders';
import { safeUrl } from './utils/safe-url';

/**
 * schema.org ma'lumotlari — faqat sahifada ko'rinib turgan haqiqiy ma'lumotdan. Reyting, sharh, narx va FAQ yo'q:
 * bizda bunday ma'lumot yo'q. Klip uchun VideoObject berilmaydi — uni ko'rish akkaunt talab qiladi.
 */
type Node = Record<string, unknown>;
type Artist = { id: string; name: string };

const isoDuration = (sec: number) => `PT${Math.floor(sec / 60)}M${Math.round(sec % 60)}S`;
const image = (url: string | null | undefined) => safeUrl(url) ?? undefined;

export function siteJsonLd(site: string, description: string): object {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${site}/#organization`,
        name: 'ZoʻrNavo',
        alternateName: 'Zornavo',
        url: site,
        logo: `${site}/icons/icon-512.png`,
      },
      {
        '@type': 'WebSite',
        '@id': `${site}/#website`,
        name: 'ZoʻrNavo',
        alternateName: 'Zornavo',
        url: site,
        description,
        inLanguage: ['uz-Latn', 'uz-Cyrl', 'ru', 'en'],
        publisher: { '@id': `${site}/#organization` },
      },
    ],
  };
}

export function entityJsonLd<K extends EntityKind>(
  kind: K,
  data: EntityData<K>,
  ctx: { site: string; locale: Locale; url: string; homeLabel: string; description?: string },
): object | null {
  const { site } = ctx;
  const artistRef = (a: Artist): Node => ({
    '@type': 'MusicGroup',
    '@id': `${site}/artist/${a.id}`,
    name: a.name,
    url: `${site}/artist/${a.id}`,
  });
  const by = (list: Artist[]) => (list.length === 1 ? artistRef(list[0]!) : list.map(artistRef));
  const trackRef = (t: EntityData<'album'>['tracks'][number]): Node => ({
    '@type': 'MusicRecording',
    '@id': `${site}/track/${t.id}`,
    name: t.title,
    url: `${site}/track/${t.id}`,
    duration: isoDuration(t.durationSec),
    byArtist: by(t.artists),
  });
  const base = (type: string, id: string, name: string): Node => ({
    '@type': type,
    '@id': `${site}/${kind}/${id}`,
    name,
    url: ctx.url,
    description: ctx.description,
  });
  const crumbs = (...items: Array<[string, string]>): Node => ({
    '@type': 'BreadcrumbList',
    itemListElement: [[ctx.homeLabel, site] as [string, string], ...items].map(
      ([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item }),
    ),
  });
  // Musiqa va so'z mualliflari (sahifadagi "Mualliflar" ro'yxati). AI treklarda bastakor maydoni xizmat nomi bo'lishi
  // mumkin — uni odam deb ko'rsatmaymiz.
  const composition = (t: EntityData<'track'>): Node | undefined => {
    const people = (role: 'music' | 'lyrics') => {
      const list = t.credits
        .filter((c) => c.role === role)
        .map((c) => ({ '@type': 'Person', name: c.name }));
      return list.length ? list : undefined;
    };
    const composer = t.ai ? undefined : people('music');
    const lyricist = people('lyrics');
    return composer || lyricist
      ? { '@type': 'MusicComposition', name: t.title, composer, lyricist }
      : undefined;
  };
  const collection = (name: string, tracks: EntityData<'album'>['tracks']): Node => ({
    ...base('CollectionPage', data.id, name),
    isPartOf: { '@id': `${site}/#website` },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: tracks.length,
      itemListElement: tracks.map((t, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        item: trackRef(t),
      })),
    },
  });
  const graph = (...nodes: Node[]) => ({ '@context': 'https://schema.org', '@graph': nodes });

  if (kind === 'track') {
    const t = data as EntityData<'track'>;
    const first = t.artists[0];
    return graph(
      {
        ...base('MusicRecording', t.id, t.title),
        duration: isoDuration(t.durationSec),
        image: image(t.coverUrl),
        datePublished: t.releaseDate ?? undefined,
        genre: t.genre?.name,
        byArtist: by(t.artists),
        recordingOf: composition(t),
        inAlbum: t.album
          ? {
              '@type': 'MusicAlbum',
              '@id': `${site}/album/${t.album.id}`,
              name: t.album.title,
              url: `${site}/album/${t.album.id}`,
            }
          : undefined,
      },
      crumbs(...(first ? [[first.name, `${site}/artist/${first.id}`] as [string, string]] : []), [
        t.title,
        `${site}/track/${t.id}`,
      ]),
    );
  }
  if (kind === 'album') {
    const a = data as EntityData<'album'>;
    const first = a.artists[0];
    return graph(
      {
        ...base('MusicAlbum', a.id, a.title),
        image: image(a.coverUrl),
        datePublished: a.releaseDate ?? undefined,
        byArtist: by(a.artists),
        numTracks: a.tracks.length,
        track: a.tracks.map(trackRef),
      },
      crumbs(...(first ? [[first.name, `${site}/artist/${first.id}`] as [string, string]] : []), [
        a.title,
        `${site}/album/${a.id}`,
      ]),
    );
  }
  if (kind === 'artist') {
    const a = data as EntityData<'artist'>;
    return graph(
      {
        ...base('MusicGroup', a.id, a.name),
        image: image(a.avatarUrl),
        track: a.topTracks.map(trackRef),
        album: a.albums.map((x) => ({
          '@type': 'MusicAlbum',
          '@id': `${site}/album/${x.id}`,
          name: x.title,
          url: `${site}/album/${x.id}`,
        })),
      },
      crumbs([a.name, `${site}/artist/${a.id}`]),
    );
  }
  if (kind === 'playlist') {
    const p = data as EntityData<'playlist'>;
    return graph(
      {
        ...base('MusicPlaylist', p.id, p.title),
        image: image(p.coverUrl),
        numTracks: p.tracks.length,
        track: p.tracks.slice(0, 50).map(trackRef),
      },
      crumbs([p.title, `${site}/playlist/${p.id}`]),
    );
  }
  if (kind === 'genre' || kind === 'mood') {
    const d = data as EntityData<'genre'> | EntityData<'mood'>;
    const tracks = 'topTracks' in d ? d.topTracks : d.tracks;
    if (!tracks.length) return null;
    return graph(collection(d.name, tracks), crumbs([d.name, `${site}/${kind}/${d.id}`]));
  }
  return null;
}
