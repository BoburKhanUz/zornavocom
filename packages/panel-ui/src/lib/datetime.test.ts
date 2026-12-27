import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { translitMessages } from '@zornavo/shared';
import { commonEn, commonRu, commonUz } from '../i18n/common';
import { I18nProvider } from '../i18n/provider';
import { DateInput, DateTimeInput } from '../components/date-input';
import {
  addDaysIso,
  displayToIsoDate,
  isoDateToDisplay,
  maskDateTyping,
  monthGrid,
  normalizeTime,
  todayIn,
  zonedParts,
  zonedToIso,
} from './datetime';

describe('platforma vaqti (Asia/Tashkent) — brauzer mintaqasidan mustaqil', () => {
  it('kiritilgan 19:00 Toshkent → 14:00Z va qaytib 19:00 (00:00 emas)', () => {
    const iso = zonedToIso('2026-12-24', '19:00');
    expect(iso).toBe('2026-12-24T14:00:00.000Z');
    expect(zonedParts(iso)).toEqual({ date: '2026-12-24', time: '19:00' });
    expect(zonedParts('2026-12-24T20:30:00.000Z')).toEqual({ date: '2026-12-25', time: '01:30' });
  });
  it('boshqa mintaqa (konfiguratsiya qilinsa)', () => {
    expect(zonedToIso('2026-07-01', '12:00', 'Europe/Moscow')).toBe('2026-07-01T09:00:00.000Z');
    expect(zonedToIso('2026-07-01', '12:00', 'America/New_York')).toBe('2026-07-01T16:00:00.000Z');
  });
  it('dd.MM.yyyy formatlash, tahlil, niqob', () => {
    expect(isoDateToDisplay('2026-02-05')).toBe('05.02.2026');
    expect(displayToIsoDate('5.2.2026')).toBe('2026-02-05');
    expect(displayToIsoDate('05022026')).toBe('2026-02-05');
    expect(displayToIsoDate('30.02.2026')).toBeNull();
    expect(displayToIsoDate('02/30/2026')).toBeNull();
    expect(displayToIsoDate('')).toBe('');
    expect(maskDateTyping('0502202')).toBe('05.02.202');
    expect(normalizeTime('9:05')).toBe('09:05');
    expect(normalizeTime('1905')).toBe('19:05');
    expect(normalizeTime('7')).toBe('07:00');
    expect(normalizeTime('24:00')).toBeNull();
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(todayIn('Asia/Tashkent', Date.parse('2026-12-24T20:00:00Z'))).toBe('2026-12-25');
  });
  it('kalendar dushanbadan boshlanadi', () => {
    const g = monthGrid(2026, 12); // 1-dekabr 2026 — seshanba
    expect(g[0]!.slice(0, 2)).toEqual([null, '2026-12-01']);
    expect(g.flat().filter(Boolean)).toHaveLength(31);
  });
});

describe('DateInput / DateTimeInput (SSR)', () => {
  const dicts = {
    'uz-Latn': commonUz,
    'uz-Cyrl': translitMessages(commonUz),
    ru: commonRu,
    en: commonEn,
  } as never;
  const render = (el: ReturnType<typeof createElement>, locale: 'uz-Latn' | 'en' = 'uz-Latn') =>
    renderToStaticMarkup(
      createElement(I18nProvider, { initialLocale: locale, dictionaries: dicts, children: el }),
    );
  it("brauzer formatisiz: dd.MM.yyyy va 24 soat, 'Toshkent vaqti' yorlig'i; type=date/datetime-local yo'q", () => {
    const html = render(
      createElement(DateTimeInput, {
        value: '2026-12-24T14:00:00.000Z',
        onChange: () => undefined,
        'aria-label': 'Boshlanish',
      }),
    );
    expect(html).toContain('value="24.12.2026"');
    expect(html).toContain('value="19:00"');
    expect(html).toContain('Toshkent vaqti');
    expect(html).not.toMatch(/type="(date|datetime-local|time)"/);
    const en = render(
      createElement(DateInput, { value: '2026-03-07', onChange: () => undefined }),
      'en',
    );
    expect(en).toContain('value="07.03.2026"');
    expect(en).toContain('placeholder="dd.mm.yyyy"');
  });
});

describe('kun chegaralari (audit filtri)', () => {
  it('Toshkent kuni: 00:00 dan 23:59:59.999 gacha', async () => {
    const { zonedDayStartIso, zonedDayEndIso } = await import('./datetime');
    expect(zonedDayStartIso('2026-12-24')).toBe('2026-12-23T19:00:00.000Z');
    expect(zonedDayEndIso('2026-12-24')).toBe('2026-12-24T18:59:59.999Z');
    expect(zonedDayStartIso('')).toBeUndefined();
  });
});
