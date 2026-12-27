import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Locale } from '@zornavo/shared';
import { I18nProvider } from '@zornavo/panel-ui';
import { dictionaries } from '@/lib/dictionaries';
import { PayoutBlockNotice } from './payout-block';

const render = (props: Parameters<typeof PayoutBlockNotice>[0], locale: Locale = 'en') =>
  renderToStaticMarkup(
    createElement(
      I18nProvider as (
        p: Omit<Parameters<typeof I18nProvider>[0], 'children'>,
      ) => ReturnType<typeof I18nProvider>,
      { initialLocale: locale, dictionaries },
      createElement(PayoutBlockNotice, props),
    ),
  );

describe('PayoutBlockNotice', () => {
  it('har bir sabab uchun tarjima qilingan matn; rekvizit sabablarida sozlamalarga CTA', () => {
    const pending = render({ block: 'accountPending', min: '100 000 UZS' });
    expect(pending).toContain('data-reason="accountPending"');
    expect(pending).toContain('Your payout details are being verified');
    expect(pending).toContain('href="/settings?tab=payout"');
    expect(pending).toContain('View payout details');

    expect(render({ block: 'noAccount', min: '' })).toContain('Add payout details');
    const rejected = render({
      block: 'accountRejected',
      rejectionReason: 'IBAN mos emas',
      min: '',
    });
    expect(rejected).toContain('Update payout details');
    expect(rejected).toContain('Reason: IBAN mos emas');
  });

  it("minimal summa va ruxsat yo'qligida CTA yo'q", () => {
    const below = render({ block: 'belowMinimum', min: '100 000 UZS' });
    expect(below).toContain('below the minimum payout');
    expect(below).toContain('100 000 UZS');
    expect(below).not.toContain('payout-block-cta');
    expect(render({ block: 'noPermission', min: '' })).not.toContain('payout-block-cta');
  });

  it('4 tilda (uz-Latn, uz-Cyrl, ru, en) kalitlar mavjud', () => {
    for (const locale of ['uz-Latn', 'uz-Cyrl', 'ru', 'en'] as const) {
      const html = render({ block: 'accountRejected', rejectionReason: 'x', min: '' }, locale);
      expect(html).not.toContain('payoutX.');
    }
    expect(render({ block: 'accountPending', min: '' }, 'uz-Latn')).toContain(
      'Rekvizitlarni koʻrish',
    );
    expect(render({ block: 'noAccount', min: '' }, 'ru')).toContain('Указать реквизиты');
  });
});
