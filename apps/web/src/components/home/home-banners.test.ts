import { clientHomeFeedSchema } from '@zornavo/shared';
import { describe, expect, it } from 'vitest';

const base = {
  premiere: null,
  trending: [],
  newReleases: [],
  collections: [],
  popularArtists: [],
  genres: [],
};
const section = {
  id: 's1',
  type: 'hero_banner',
  items: [
    {
      kind: 'banner',
      banner: { id: 'b', title: 'T', subtitle: null, imageUrl: null, target: null, link: null },
    },
  ],
};

describe('bosh sahifa javobi (klient)', () => {
  it("eski API javobi (banner va tartibsiz) ham o'qiladi", () => {
    expect(clientHomeFeedSchema.parse(base)).toMatchObject({
      banners: [],
      blocks: null,
      sections: [],
    });
  });

  it("tartib sozlanmagan bo'lsa takroriy `sections` tashlanadi, sozlangan bo'lsa qoladi", () => {
    expect(
      clientHomeFeedSchema.parse({ ...base, blocks: null, sections: [section] }).sections,
    ).toEqual([]);
    const blocks = [{ type: 'hero_banner', sectionId: 's1', title: null }];
    expect(
      clientHomeFeedSchema.parse({ ...base, blocks, sections: [section] }).sections,
    ).toHaveLength(1);
  });

  it("notanish bo'lim turi bosh sahifani yiqitmaydi", () => {
    const f = clientHomeFeedSchema.parse({
      ...base,
      blocks: [{ type: 'kelajak', sectionId: null, title: null }],
    });
    expect(f.blocks).toBeNull();
  });
});
