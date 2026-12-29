import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { JsonLd, serializeJsonLd } from '@/components/seo/json-ld';
import { seoMessages } from '@/components/seo/i18n';
import { entityJsonLd, siteJsonLd } from './structured-data';
import { coverSrcSet, coverVariant } from './utils/cover-variants';

const ctx = {
  site: 'https://zornavo.test',
  locale: 'uz-Latn' as const,
  url: 'https://zornavo.test/track/t1',
  homeLabel: 'Bosh sahifa',
  description: 'Tavsif',
};
const artist = { id: 'a1', name: 'Rayhon' };
const track = {
  id: 't1',
  title: '</script><script>alert(1)</script>',
  durationSec: 222,
  coverUrl: 'https://cdn.test/c.jpg',
  artists: [artist],
  album: { id: 'al1', title: 'Bahor' },
  genre: { name: 'Estrada' },
  releaseDate: '2026-05-01',
  ai: false,
  credits: [
    { role: 'performer', name: 'Rayhon' },
    { role: 'music', name: 'Bastakor' },
    { role: 'lyrics', name: 'Shoir' },
  ],
};
type Graph = { '@graph': Array<Record<string, unknown>> };

describe('JSON-LD', () => {
  it('trek: ijrochi, albom, davomiylik va breadcrumb', () => {
    const g = (entityJsonLd('track', track as never, ctx) as Graph)['@graph'];
    expect(g[0]).toMatchObject({
      '@type': 'MusicRecording',
      '@id': 'https://zornavo.test/track/t1',
      duration: 'PT3M42S',
      genre: 'Estrada',
      byArtist: { '@type': 'MusicGroup', url: 'https://zornavo.test/artist/a1' },
      inAlbum: { '@id': 'https://zornavo.test/album/al1' },
    });
    const items = g[1]!.itemListElement as Array<{ position: number; name: string }>;
    expect(items.map((i) => i.position)).toEqual([1, 2, 3]);
    expect(items[1]!.name).toBe('Rayhon');
  });

  it('mualliflar: musiqa va soʻz muallifi; AI trekda bastakor odam deb koʻrsatilmaydi', () => {
    const work = (t: object) =>
      (entityJsonLd('track', t as never, ctx) as Graph)['@graph'][0]!.recordingOf;
    const lyricist = [{ '@type': 'Person', name: 'Shoir' }];
    expect(work(track)).toMatchObject({
      '@type': 'MusicComposition',
      composer: [{ '@type': 'Person', name: 'Bastakor' }],
      lyricist,
    });
    const ai = work({ ...track, ai: true }) as Record<string, unknown>;
    expect(ai.composer).toBeUndefined();
    expect(ai.lyricist).toEqual(lyricist);
    expect(work({ ...track, credits: [] })).toBeUndefined();
  });

  it('janr: CollectionPage ichida treklar roʻyxati; boʻsh janrda belgi yoʻq', () => {
    const genre = { id: 'g1', name: 'Estrada', topTracks: [track], albums: [], playlists: [] };
    const g = (entityJsonLd('genre', genre as never, ctx) as Graph)['@graph'];
    expect(g[0]).toMatchObject({
      '@type': 'CollectionPage',
      mainEntity: {
        numberOfItems: 1,
        itemListElement: [{ position: 1, item: { '@type': 'MusicRecording' } }],
      },
    });
    expect(entityJsonLd('genre', { ...genre, topTracks: [] } as never, ctx)).toBeNull();
  });

  it("foydalanuvchi matni skript tegini yopa olmaydi, JSON esa o'qiladi", () => {
    const data = entityJsonLd('track', track as never, ctx)!;
    const html = renderToStaticMarkup(createElement(JsonLd, { data }));
    expect(html.match(/<\/script/g)).toHaveLength(1);
    expect(html).not.toContain('<script>alert');
    const json = html.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '');
    expect((JSON.parse(json) as Graph)['@graph'][0]!.name).toBe(track.title);
    expect(serializeJsonLd({ a: '<&>' })).toBe('{"a":"\\u003c\\u0026\\u003e"}');
  });

  it("sayt: tashkilot va veb-sayt; to'qib chiqarilgan maydon (reyting, narx, ijtimoiy tarmoq) yo'q", () => {
    const s = JSON.stringify(siteJsonLd('https://zornavo.test', 'Tavsif'));
    expect(s).toContain('"Organization"');
    expect(s).not.toMatch(/aggregateRating|review|sameAs|offers/);
    expect(entityJsonLd('video', {} as never, ctx)).toBeNull();
  });

  it('SEO matnlari: 4 tilda bir xil kalitlar', () => {
    const keys = Object.keys(seoMessages['uz-Latn']).sort();
    for (const m of Object.values(seoMessages)) expect(Object.keys(m).sort()).toEqual(keys);
  });
});

describe('muqova variantlari', () => {
  it("faqat CDN'dagi `display.jpg` uchun WebP to'plami", () => {
    const u = 'https://cdn.test/img/a1/v1/display.jpg';
    expect(coverSrcSet(u)).toBe(
      'https://cdn.test/img/a1/v1/300.webp 300w, https://cdn.test/img/a1/v1/640.webp 640w',
    );
    expect(coverVariant(u, 300)).toBe('https://cdn.test/img/a1/v1/300.webp');
    expect(coverSrcSet('/mock-covers/1.svg')).toBeNull();
    expect(coverSrcSet('https://lh3.example/x.jpg')).toBeNull();
    expect(coverSrcSet(null)).toBeNull();
  });
});
