import { describe, expect, it } from 'vitest';
import { APP_LINK_PATHS, appleAppSiteAssociation, assetLinks } from './app-links';

const FP = Array.from({ length: 32 }, () => 'AB').join(':');

describe('universal / app links', () => {
  it("sozlanmagan yoki noto'g'ri qiymat — null (404)", () => {
    expect(appleAppSiteAssociation({})).toBeNull();
    expect(appleAppSiteAssociation({ APP_LINKS_APPLE_TEAM_ID: 'short' })).toBeNull();
    expect(assetLinks({})).toBeNull();
    expect(assetLinks({ APP_LINKS_ANDROID_SHA256: 'nope' })).toBeNull();
  });

  it("AASA: team + bundle, barcha ilova yo'llari", () => {
    const a = appleAppSiteAssociation({
      APP_LINKS_APPLE_TEAM_ID: 'ABCDE12345',
      APP_LINKS_IOS_BUNDLE_IDS: 'com.zornavo.app, com.zornavo.app.preview',
    }) as {
      applinks: { details: Array<{ appIDs: string[]; components: Array<{ '/': string }> }> };
    };
    expect(a.applinks.details[0]!.appIDs).toEqual([
      'ABCDE12345.com.zornavo.app',
      'ABCDE12345.com.zornavo.app.preview',
    ]);
    expect(a.applinks.details[0]!.components.map((c) => c['/'])).toEqual([...APP_LINK_PATHS]);
  });

  it('W35: profil (`/u/<nom>`), klip va ulashilgan pleylist/qisqa havolalar ilovada ochiladi', () => {
    for (const p of ['/u/*', '/video/*', '/playlist/*', '/s/*'])
      expect(APP_LINK_PATHS).toContain(p);
  });

  it('assetlinks: paket va barmoq izlari (katta harf)', () => {
    const l = assetLinks({ APP_LINKS_ANDROID_SHA256: FP.toLowerCase() }) as Array<{
      target: { package_name: string; sha256_cert_fingerprints: string[] };
    }>;
    expect(l[0]!.target).toMatchObject({
      package_name: 'com.zornavo.app',
      sha256_cert_fingerprints: [FP],
    });
  });
});
