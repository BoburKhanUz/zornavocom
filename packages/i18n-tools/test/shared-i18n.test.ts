import { describe, expect, it } from 'vitest';
import {
  apiErrorMessage,
  compareCatalogs,
  extractParams,
  formatCompact,
  formatDate,
  formatDateTime,
  formatMonth,
  formatNumber,
  formatPercent,
  formatRelative,
  formatUzs,
  formatUzsMinor,
  latinLeftovers,
  latnToCyrl,
} from '@zornavo/shared';

const sp = (s: string) => s.replace(/\u00a0/g, ' ');

describe('latnToCyrl', () => {
  it.each([
    ["O'zbekiston", 'Ўзбекистон'],
    ['Oʻzbekiston', 'Ўзбекистон'],
    ['Shartnoma', 'Шартнома'],
    ["yo'q", 'йўқ'],
    ["g'oya", 'ғоя'],
    ['choy', 'чой'],
    ['Yangi reliz', 'Янги релиз'],
    ['eng yaxshi', 'энг яхши'],
    ['teatr', 'театр'],
    ['poeziya', 'поэзия'],
    ["ma'lumot", 'маълумот'],
    ["e'lon", 'эълон'],
    ["Is'hoq", 'Исҳоқ'],
    ['yetkazib', 'етказиб'],
    ['yoshlar', 'ёшлар'],
    ['yulduz', 'юлдуз'],
    ['moderatsiya', 'модерация'],
    ['Integratsiyalar', 'Интеграциялар'],
    ['funksiya', 'функция'],
    ['premyeralar', 'премьералар'],
    ['sentabr', 'сентябр'],
    ['konsert', 'концерт'],
    ['Pleylist', 'Плейлист'],
    ['ISRC kodi', 'ISRC коди'],
    ['ism-sharif', 'исм-шариф'],
  ])('%s → %s', (lat, cyr) => expect(latnToCyrl(lat)).toBe(cyr));

  it("placeholder, ICU, teg, URL, email, brend va qisqartmalar o'zgarmaydi", () => {
    expect(latnToCyrl('{count} ta trek ISRC Zornavo')).toBe('{count} та трек ISRC Zornavo');
    expect(latnToCyrl('SMS kod')).toBe('СМС код');
    expect(latnToCyrl('{n, plural, one {# trek} other {# trek}}')).toBe(
      '{n, plural, one {# трек} other {# трек}}',
    );
    expect(latnToCyrl('<b>Diqqat</b> https://zornavo.com/help yoki help@zornavo.com')).toBe(
      '<b>Диққат</b> https://zornavo.com/help ёки help@zornavo.com',
    );
    expect(latnToCyrl("Zornavo Studio'ga kirish")).toBe("Zornavo Studio'га кириш");
    expect(latnToCyrl("Zornavo'da Premium")).toBe("Zornavo'да Premium");
  });

  it("brendning ko'rinadigan nomi ZoʻrNavo kirillda ham lotincha qoladi (qo'shimchalar o'giriladi)", () => {
    expect(latnToCyrl('{count} ta trek ISRC ZoʻrNavo')).toBe('{count} та трек ISRC ZoʻrNavo');
    expect(latnToCyrl("ZoʻrNavo Studio'ga kirish")).toBe("ZoʻrNavo Studio'га кириш");
    expect(latnToCyrl("ZoʻrNavo'da Premium")).toBe("ZoʻrNavo'да Premium");
    expect(latnToCyrl('ZoʻrNavo’ga xush kelibsiz')).toBe('ZoʻrNavo’га хуш келибсиз');
    expect(latnToCyrl('ZoʻrNavoʼga xush kelibsiz')).toBe('ZoʻrNavoʼга хуш келибсиз');
    expect(latnToCyrl('ZoʻrNavoning yangi versiyasi')).toBe('ZoʻrNavoнинг янги версияси');
    expect(latnToCyrl('Faqat ZoʻrNavo Admin xodimlari')).toBe('Фақат ZoʻrNavo Admin ходимлари');
    // oddiy "zoʻr" so'zi brend emas — odatdagidek o'giriladi
    expect(latnToCyrl('zoʻr navolar')).toBe('зўр наволар');
    expect(latnToCyrl('Telegram orqali {{name}}')).toBe('Telegram орқали {{name}}');
    expect(latnToCyrl('[mm:ss.xx] format')).toBe('[mm:ss.xx] формат');
  });
});

describe('formatlash', () => {
  it("raqamlar: o'zbek/rus — bo'shliq va vergul, ingliz — vergul va nuqta", () => {
    expect(sp(formatNumber(1234567, 'uz-Latn'))).toBe('1 234 567');
    expect(sp(formatNumber(1234.5, 'uz-Cyrl', { maxFraction: 1 }))).toBe('1 234,5');
    expect(sp(formatNumber(-1234, 'ru'))).toBe('-1 234');
    expect(formatNumber(1234567.25, 'en', { maxFraction: 2 })).toBe('1,234,567.25');
    expect(formatNumber(5, 'uz-Latn', { signed: true })).toBe('+5');
  });
  it("so'm", () => {
    expect(sp(formatUzs(25000, 'uz-Latn'))).toBe('25 000 soʻm');
    expect(sp(formatUzs(25000, 'uz-Cyrl'))).toBe('25 000 сўм');
    expect(sp(formatUzs(25000, 'ru'))).toBe('25 000 сум');
    expect(sp(formatUzs(25000, 'en'))).toBe('25,000 UZS');
    expect(sp(formatUzsMinor(2_500_050, 'uz-Latn', { fraction: true }))).toBe('25 000,5 soʻm');
  });
  it('ixcham va foiz', () => {
    expect(sp(formatCompact(2_450_000, 'uz-Latn'))).toBe('2,5 mln');
    expect(sp(formatCompact(12_500, 'uz-Cyrl'))).toBe('12,5 минг');
    expect(formatCompact(2_450_000, 'en')).toBe('2.5M');
    expect(sp(formatCompact(9999, 'uz-Latn'))).toBe('9 999');
    expect(formatPercent(0.125, 'uz-Latn')).toBe('12,5%');
    expect(formatPercent(0.125, 'en')).toBe('12.5%');
  });
  it("sana: Toshkent vaqti, o'zbekcha oy nomlari ICU'siz", () => {
    // 2026-12-31 20:30 UTC = 2027-01-01 01:30 Toshkent
    const iso = '2026-12-31T20:30:00Z';
    expect(formatDate(iso, 'uz-Latn')).toBe('1-yanvar, 2027');
    expect(formatDate(iso, 'uz-Cyrl', { month: 'short' })).toBe('1-янв, 2027');
    expect(formatDateTime(iso, 'uz-Latn')).toBe('1-yan, 2027, 01:30');
    expect(formatDate(iso, 'uz-Latn', { month: 'numeric' })).toBe('01.01.2027');
    expect(formatDate('2026-09-15', 'uz-Cyrl')).toBe('15-сентябр, 2026');
    expect(formatDate(iso, 'en')).toBe('1 January 2027');
    expect(formatDate(iso, 'ru')).toBe('1 января 2027');
    expect(formatMonth('2026-10-05', 'uz-Latn')).toBe('oktabr 2026');
    expect(formatDate(null, 'uz-Latn')).toBe('—');
  });
  it('nisbiy vaqt', () => {
    const now = Date.parse('2026-12-22T12:00:00Z');
    expect(formatRelative('2026-12-22T11:55:00Z', 'uz-Latn', now)).toBe('5 daq. oldin');
    expect(formatRelative('2026-12-22T09:00:00Z', 'uz-Cyrl', now)).toBe('3 соат олдин');
    expect(formatRelative('2026-12-01T09:00:00Z', 'uz-Latn', now)).toBe('1-dek, 2026');
  });
});

describe("lug'at tekshiruvi", () => {
  it('parametrlar: oddiy, ICU, i18next, teglar', () => {
    expect(extractParams('{a} va {b}')).toEqual(['a', 'b']);
    expect(extractParams('{count, plural, one {# trek {name}} other {# trek}}')).toEqual([
      'count',
      'name',
    ]);
    expect(extractParams('Salom {{name}}')).toEqual(['name']);
    expect(extractParams('<b>{x}</b>')).toEqual(['<b>', 'x']);
  });
  it("kalit, bo'sh qiymat, parametr va lotin qoldiqlari", () => {
    const issues = compareCatalogs(
      { a: 'Salom {name}', b: { c: 'Trek' }, d: 'Bor' },
      {
        'uz-Cyrl': { a: 'Салом {nom}', b: { c: 'Trek' }, d: 'Бор', x: 'ортиқча' },
        en: { a: 'Hi {name}', b: { c: '' } },
      },
    );
    expect(issues.map((i) => `${i.locale}:${i.problem}:${i.key}`).sort()).toEqual(
      [
        'en:empty:b.c',
        'en:missing:d',
        'uz-Cyrl:extra:x',
        'uz-Cyrl:latin:b.c',
        'uz-Cyrl:params:a',
      ].sort(),
    );
    expect(latinLeftovers('Zornavo Premium · ISRC · {name} · 2FA')).toEqual([]);
    expect(latinLeftovers('ZoʻrNavo Premium · ZoʻrNavo’га · {name}')).toEqual([]);
  });
  it('API xato matni va zaxira', () => {
    expect(apiErrorMessage('OTP_INVALID', 'ru')).toBe('Неверный код');
    expect(apiErrorMessage('SOMETHING_NEW', 'en')).toBe('Something went wrong. Please try again');
    expect(apiErrorMessage(null, 'uz-Cyrl')).toBe('Нимадир хато кетди. Қайта уриниб кўринг');
  });
});
