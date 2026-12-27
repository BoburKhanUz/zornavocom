import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { recoveryCodesFileText, translitMessages, type Locale } from '@zornavo/shared';
import { commonEn, commonRu, commonUz } from '../i18n/common';
import { I18nProvider } from '../i18n/provider';
import type { Messages } from '../i18n/core';
import {
  MfaCodeEntry,
  RecoveryCodesList,
  normalizeRecoveryCode,
  recoveryLevel,
} from './recovery-codes';

const dictionaries = {
  'uz-Latn': commonUz,
  'uz-Cyrl': translitMessages(commonUz),
  ru: commonRu,
  en: commonEn,
} as unknown as Record<Locale, Messages>;
const render = (locale: Locale, el: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(
    createElement(I18nProvider, { initialLocale: locale, dictionaries, children: el }),
  );

describe('zaxira kodlar: kiritish va holat', () => {
  it("normalizeRecoveryCode: registr, bo'shliq, chiziqcha e'tiborsiz; 8 belgidan boshqasi — null", () => {
    expect(normalizeRecoveryCode('ABCD EFGH')).toBe('abcd-efgh');
    expect(normalizeRecoveryCode(' ab2d-3fgh ')).toBe('ab2d-3fgh');
    expect(normalizeRecoveryCode('abcdefgh')).toBe('abcd-efgh');
    expect(normalizeRecoveryCode('abc-def')).toBeNull();
    expect(normalizeRecoveryCode('abcd-efghi')).toBeNull();
    expect(normalizeRecoveryCode('')).toBeNull();
  });

  it("recoveryLevel: 2FA/kodlar yo'q — none; 0 — empty; chegaradan kam — low (chegara settings'dan keladi)", () => {
    expect(recoveryLevel({ mfaEnabled: false, remaining: 0, total: 0, lowThreshold: 3 })).toBe(
      'none',
    );
    expect(recoveryLevel({ mfaEnabled: true, remaining: 0, total: 0, lowThreshold: 3 })).toBe(
      'none',
    );
    expect(recoveryLevel({ mfaEnabled: true, remaining: 0, total: 10, lowThreshold: 3 })).toBe(
      'empty',
    );
    expect(recoveryLevel({ mfaEnabled: true, remaining: 2, total: 10, lowThreshold: 3 })).toBe(
      'low',
    );
    expect(recoveryLevel({ mfaEnabled: true, remaining: 3, total: 10, lowThreshold: 3 })).toBe(
      'ok',
    );
    expect(recoveryLevel({ mfaEnabled: true, remaining: 4, total: 10, lowThreshold: 5 })).toBe(
      'low',
    );
  });

  it('yuklab olinadigan fayl: sarlavha, sana va raqamlangan kodlar', () => {
    const text = recoveryCodesFileText(
      ['abcd-efgh', 'ijkm-npqr'],
      'ZoʻrNavo Admin',
      new Date('2026-12-24T00:00:00Z'),
    );
    expect(text).toBe('ZoʻrNavo Admin\n2026-12-24T00:00:00.000Z\n\n01. abcd-efgh\n02. ijkm-npqr\n');
  });
});

describe('zaxira kodlar UI (4 tilda)', () => {
  for (const locale of ['uz-Latn', 'uz-Cyrl', 'ru', 'en'] as const) {
    it(`${locale}: kodlar ro'yxati, nusxa/yuklab olish, "saqladim"siz "Tayyor" o'chiq`, () => {
      const html = render(
        locale,
        createElement(RecoveryCodesList, {
          codes: ['abcd-efgh', 'ijkm-npqr'],
          product: 'Admin',
          onDone: () => undefined,
        }),
      );
      const d = dictionaries[locale] as unknown as typeof commonUz;
      expect(html).toContain('abcd-efgh');
      expect(html).toContain('ijkm-npqr');
      for (const k of ['showOnceTitle', 'copyAll', 'download', 'savedConfirm'] as const)
        expect(html).toContain(d.mfaRecovery[k].replace(/'/g, '&#x27;'));
      expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[^<]*<!-- -->|<button[^>]*disabled=""/);
      expect(html).not.toContain('mfaRecovery.');
    });
  }

  it("MfaCodeEntry: standart — 6 xonali kod, zaxira kodga o'tish tugmasi", () => {
    const html = render(
      'en',
      createElement(MfaCodeEntry, { label: 'Code', onSubmit: () => undefined }),
    );
    expect(html).toContain(commonEn.mfaRecovery.useRecovery);
    expect(
      html.match(/inputmode="numeric"/g)?.length ?? html.match(/<input/g)?.length,
    ).toBeGreaterThanOrEqual(6);
  });
});
