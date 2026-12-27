import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { API_ERROR_MESSAGES, VALIDATION_MESSAGES } from '@zornavo/shared';
import { ApiError } from './errors';
import { useApiErrorText, useValidationText } from './error-text';

function Probe({ error, message }: { error: unknown; message?: unknown }) {
  const api = useApiErrorText();
  const v = useValidationText();
  return createElement('p', null, `${api(error) ?? 'null'}|${v(message) ?? 'null'}`);
}

const render = (locale: 'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en', error: unknown, message?: unknown) =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      {
        locale,
        messages: {
          apiErrors: API_ERROR_MESSAGES[locale],
          validationCodes: VALIDATION_MESSAGES[locale],
        },
        timeZone: 'Asia/Tashkent',
      } as Omit<ComponentProps<typeof NextIntlClientProvider>, 'children'> as ComponentProps<
        typeof NextIntlClientProvider
      >,
      createElement(Probe, { error, message }),
    ),
  );

describe('API xato matni: VALIDATION_ERROR → validatsiya kodi (4 tilda)', () => {
  const err = new ApiError({
    statusCode: 400,
    code: 'VALIDATION_ERROR',
    message: 'x',
    details: [{ path: 'code', message: 'OTP_CODE_INVALID' }],
  });
  for (const locale of ['uz-Latn', 'uz-Cyrl', 'ru', 'en'] as const) {
    it(locale, () => {
      const html = render(locale, err, 'PHONE_INVALID');
      expect(html).toContain(VALIDATION_MESSAGES[locale].OTP_CODE_INVALID.replace(/'/g, '&#x27;'));
      expect(html).toContain(VALIDATION_MESSAGES[locale].PHONE_INVALID.replace(/'/g, '&#x27;'));
      expect(html).not.toContain('OTP_CODE_INVALID');
    });
  }
  it("noma'lum detal — umumiy VALIDATION_ERROR matni; kod emas — null", () => {
    const other = new ApiError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'x',
      details: [{ path: 'a', message: 'Required' }],
    });
    expect(render('en', other, 'Required')).toBe(
      `<p>${API_ERROR_MESSAGES.en.VALIDATION_ERROR}|null</p>`,
    );
    expect(
      render('en', new ApiError({ statusCode: 409, code: 'USERNAME_TAKEN', message: 'x' })),
    ).toContain(API_ERROR_MESSAGES.en.USERNAME_TAKEN);
  });
});
