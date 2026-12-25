import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { translitMessages, type Locale } from '@zornavo/shared';
import { commonEn, commonRu, commonUz } from '../i18n/common';
import { I18nProvider } from '../i18n/provider';
import type { Messages } from '../i18n/core';
import { StepUpForm } from './step-up-form';

const dictionaries = {
  'uz-Latn': commonUz,
  'uz-Cyrl': translitMessages(commonUz),
  ru: commonRu,
  en: commonEn,
} as unknown as Record<Locale, Messages>;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/"/g, '&quot;');
const render = (locale: Locale, props: Partial<Parameters<typeof StepUpForm>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(I18nProvider, {
      initialLocale: locale,
      dictionaries,
      children: createElement(StepUpForm, {
        method: 'totp',
        mode: 'code',
        onModeChange: () => undefined,
        code: '',
        onCodeChange: () => undefined,
        onSubmit: () => undefined,
        error: null,
        ...props,
      }),
    }),
  );

describe('StepUpForm: tiklash kodi bilan tasdiqlash (4 tilda)', () => {
  for (const locale of ['uz-Latn', 'uz-Cyrl', 'ru', 'en'] as const) {
    const d = dictionaries[locale] as unknown as typeof commonUz;
    it(`${locale}: 2FA bor — "tiklash kodi" havolasi; rejim almashganda matnli maydon va qaytish havolasi`, () => {
      const code = render(locale, { canUseRecovery: true });
      expect(code).toContain(esc(d.stepUp.useRecovery));
      expect(code).not.toContain('data-testid="step-up-recovery"');

      const recovery = render(locale, {
        canUseRecovery: true,
        mode: 'recovery',
        error: d.stepUp.recoveryFailed,
      });
      expect(recovery).toContain('data-testid="step-up-recovery"');
      expect(recovery).toContain('placeholder="abcd-efgh"');
      expect(recovery).toContain(esc(d.mfaRecovery.recoveryLabel));
      expect(recovery).toContain(esc(d.stepUp.useTotp));
      expect(recovery).toContain(esc(d.stepUp.recoveryFailed));
      expect(recovery).not.toMatch(/stepUp\.|mfaRecovery\./);
    });
  }

  it('SMS usuli: qaytish havolasi SMS kod haqida', () => {
    expect(render('uz-Latn', { method: 'sms', canUseRecovery: true, mode: 'recovery' })).toContain(
      esc(commonUz.stepUp.useSms),
    );
  });

  it("2FA yo'q (verifyRecovery berilmagan) — havola ham, zaxira maydoni ham yo'q (recovery rejimi e'tiborsiz)", () => {
    const html = render('uz-Latn', { mode: 'recovery' });
    expect(html).not.toContain('data-testid="step-up-toggle"');
    expect(html).not.toContain('data-testid="step-up-recovery"');
  });

  it('namuna rejim: rejimga mos maslahat', () => {
    expect(render('en', { mock: true })).toContain(esc(commonEn.stepUp.mockHint));
    expect(render('en', { mock: true, canUseRecovery: true, mode: 'recovery' })).toContain(
      esc(commonEn.stepUp.mockHintRecovery),
    );
  });
});
