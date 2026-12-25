import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import {
  API_ERROR_MESSAGES,
  presalePublicViewSchema,
  type PresalePublicView,
} from '@zornavo/shared';
import { presaleMessages } from './i18n';
import { countdownParts, payMoreExtra } from './presale-api';
import { createMockPresaleApi, MOCK_PRESALE_ID } from './mock';
import { PresaleContent } from './presale-view';

/** To'g'ridan-to'g'ri audio fayl havolasi (mp3/wav/flac/m4a/aac/ogg) yoki asl fayl yo'li. */
const AUDIO_FILE_RE = /\.(mp3|wav|flac|m4a|aac|ogg|opus)(\?|"|'|\s|$)/i;

const render = (view: PresalePublicView, locale: 'uz-Latn' | 'ru' = 'uz-Latn') =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      {
        locale,
        messages: {
          presale: presaleMessages[locale],
          apiErrors: API_ERROR_MESSAGES[locale],
          common: { close: 'x' },
        },
        timeZone: 'Asia/Tashkent',
      } as Omit<ComponentProps<typeof NextIntlClientProvider>, 'children'> as ComponentProps<
        typeof NextIntlClientProvider
      >,
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(PresaleContent, { view, onPremiere: () => undefined }),
      ),
    ),
  );

describe('payMoreExtra', () => {
  it("×2, ×3 va o'z summasi; chegaralanadi", () => {
    expect(payMoreExtra(10_000, 20_000, { kind: 'base' })).toBe(0);
    expect(payMoreExtra(10_000, 20_000, { kind: 'multiplier', n: 2 })).toBe(10_000);
    expect(payMoreExtra(10_000, 20_000, { kind: 'multiplier', n: 3 })).toBe(20_000);
    expect(payMoreExtra(10_000, 15_000, { kind: 'multiplier', n: 3 })).toBe(15_000);
    expect(payMoreExtra(10_000, 20_000, { kind: 'custom', totalUzs: 17_500 })).toBe(7_500);
    expect(payMoreExtra(10_000, 20_000, { kind: 'custom', totalUzs: 5_000 })).toBe(0);
    expect(payMoreExtra(10_000, 20_000, { kind: 'custom', totalUzs: Number.NaN })).toBe(0);
  });
});

describe('countdownParts', () => {
  it("kun/soat/daqiqa/soniya; o'tgan vaqt — done", () => {
    const now = Date.parse('2026-12-24T00:00:00Z');
    expect(countdownParts('2026-12-27T07:42:05Z', now)).toEqual({
      d: 3,
      h: 7,
      m: 42,
      s: 5,
      done: false,
    });
    expect(countdownParts('2026-12-23T00:00:00Z', now)).toMatchObject({
      d: 0,
      h: 0,
      m: 0,
      s: 0,
      done: true,
    });
  });
});

describe('presale sahifasi', () => {
  it("mock ma'lumot kontraktga mos", async () => {
    const view = await createMockPresaleApi().view(MOCK_PRESALE_ID);
    expect(
      presalePublicViewSchema.safeParse({ ...view, album: { ...view.album, coverUrl: null } })
        .success,
    ).toBe(true);
  });

  it('narx va "Sotib olish" tugmasi; xaridorga nishon', async () => {
    const view = await createMockPresaleApi().view(MOCK_PRESALE_ID);
    const html = render({
      ...view,
      me: { purchased: false, supporterNumber: null, reminded: false, isOwner: false },
    });
    expect(html).toMatch(/15[\s\u00a0\u202f]000 so/);
    expect(html).toContain('Sotib olish uchun kiring');
    const bought = render({
      ...view,
      me: { purchased: true, supporterNumber: 42, reminded: true, isOwner: false },
    });
    expect(bought).toContain('#42 qo');
    expect(bought).toContain('Hoziroq tinglash');
    expect(bought).not.toContain('Sotib olish va');
  });

  it("sahifa HTML va API javoblarida to'g'ridan-to'g'ri audio fayl havolasi yo'q", async () => {
    const api = createMockPresaleApi();
    const view = await api.view(MOCK_PRESALE_ID);
    for (const html of [
      render(view),
      render(
        { ...view, me: { purchased: true, supporterNumber: 7, reminded: false, isOwner: false } },
        'ru',
      ),
    ]) {
      expect(html).not.toMatch(AUDIO_FILE_RE);
      expect(html).not.toMatch(/<audio[^>]*\ssrc=/i);
      expect(html).not.toContain('.m3u8'); // grant faqat tugma bosilganda olinadi
    }
    const payloads = [
      view,
      await api.premieres(),
      await api.tracks(MOCK_PRESALE_ID),
      await api.myBadges(),
      await api.userBadges('x'),
    ];
    for (const p of payloads) expect(JSON.stringify(p)).not.toMatch(AUDIO_FILE_RE);
  });

  it("presale komponentlari manbasida mp3 havola yoki <audio src> yo'q", () => {
    const dir = path.dirname(new URL(import.meta.url).pathname);
    for (const f of readdirSync(dir).filter(
      (x) => x.endsWith('.tsx') || (x.endsWith('.ts') && !x.endsWith('.test.ts')),
    )) {
      const src = readFileSync(path.join(dir, f), 'utf8');
      expect(src, f).not.toMatch(AUDIO_FILE_RE);
      expect(src, f).not.toMatch(/<audio[^>]*\ssrc=/);
      expect(src, f).not.toMatch(/download=|Content-Disposition/i);
    }
  });
});
