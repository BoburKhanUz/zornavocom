import { compareCatalogs } from '@zornavo/shared';
import bEn from '@/billing/locales/en';
import bRu from '@/billing/locales/ru';
import bUzCyrl from '@/billing/locales/uz-Cyrl';
import bUzLatn from '@/billing/locales/uz-Latn';
import en from '@/i18n/locales/en';
import ru from '@/i18n/locales/ru';
import uzCyrl from '@/i18n/locales/uz-Cyrl';
import uzLatn from '@/i18n/locales/uz-Latn';
import { detectLocale } from '@/i18n';

function keys(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

const base = keys(uzLatn).sort();

describe('i18n', () => {
  it.each([
    ['uz-Cyrl', uzCyrl],
    ['ru', ru],
    ['en', en],
  ])('%s has every key of uz-Latn', (_name, locale) => {
    const k = new Set(keys(locale));
    expect(base.filter((x) => !k.has(x))).toEqual([]);
  });

  it('uz-Cyrl contains no Latin Uzbek words (except brand/tech terms)', () => {
    const latin = keys(uzCyrl)
      .map(
        (k) =>
          k
            .split('.')
            .reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], uzCyrl) as string,
      )
      .filter((v) => /\b(va|uchun|bilan|qilish|bo['ʻ]lish)\b/.test(v));
    expect(latin).toEqual([]);
  });

  it('detects the device locale', () => {
    expect(detectLocale([{ languageTag: 'uz-Cyrl-UZ', languageCode: 'uz' }])).toBe('uz-Cyrl');
    expect(detectLocale([{ languageTag: 'uz-UZ', languageCode: 'uz' }])).toBe('uz-Latn');
    expect(detectLocale([{ languageTag: 'ru-RU', languageCode: 'ru' }])).toBe('ru');
    expect(
      detectLocale([
        { languageTag: 'de-DE', languageCode: 'de' },
        { languageTag: 'en-US', languageCode: 'en' },
      ]),
    ).toBe('en');
    expect(detectLocale([{ languageTag: 'tr-TR', languageCode: 'tr' }])).toBe('uz-Latn');
  });
});

describe('i18n (umumiy tekshiruv: @zornavo/shared compareCatalogs)', () => {
  it("kalitlar bir xil, bo'sh qiymat yo'q, {{parametrlar}} mos, kirillda lotin qolmagan", () => {
    const issues = compareCatalogs(
      uzLatn,
      { 'uz-Cyrl': uzCyrl, ru, en },
      {
        i18nextPlurals: true,
        allowLatin: [
          'Lossless',
          'Wi-Fi',
          'Fi',
          'Wi',
          'Captcha',
          'Enter',
          'XX',
          'iPhone',
          'Android',
          'GarageBand',
          'YouTube',
          'Download',
        ],
      },
    );
    expect(issues).toEqual([]);
  });
  it("billing lug'ati ham to'liq", () => {
    const issues = compareCatalogs(
      bUzLatn,
      { 'uz-Cyrl': bUzCyrl, ru: bRu, en: bEn },
      { i18nextPlurals: true, allowLatin: ['Bank', 'ZORNAVO2027', 'kbit'] },
    );
    expect(issues).toEqual([]);
  });
});

// I-8: Premium sifat qatori sozlamadan (`premium_max_quality`) — matnda qo'lda yozilgan "320" yo'q.
describe('billing paywall sifat qatori', () => {
  it('4 tilda {{kbps}} bilan, lossless varianti bor', () => {
    const { AUDIO_QUALITY_KBPS } = jest.requireActual(
      '@zornavo/shared',
    ) as typeof import('@zornavo/shared');
    expect(AUDIO_QUALITY_KBPS.high).toBe(256);
    for (const loc of ['uz-Latn', 'uz-Cyrl', 'ru', 'en']) {
      const mod = jest.requireActual(`../billing/locales/${loc}`) as Record<
        string,
        { paywall: { features: Record<string, string> } }
      >;
      const dict = Object.values(mod)[0]!;
      expect(dict.paywall.features.quality).toContain('{{kbps}}');
      expect(dict.paywall.features.quality).not.toContain('320');
      expect(dict.paywall.features.qualityLossless).toBeTruthy();
    }
  });
});
