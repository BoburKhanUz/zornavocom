import { cookies, headers } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { API_ERROR_MESSAGES } from '@zornavo/shared';
import { accountMessages } from '../components/account/i18n';
import { LOCALE_COOKIE, isLocale, negotiateLocale } from './config';

/** Til URL'da emas, cookie'da saqlanadi (zornavo.com/artist/... — barcha tillar uchun bitta manzil). */
export default getRequestConfig(async () => {
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(cookieLocale)
    ? cookieLocale
    : negotiateLocale((await headers()).get('accept-language'));
  const messages = (await import(`../messages/${locale}.json`)).default;
  return {
    locale,
    // `apiErrors.*` — API'ning barcha xato kodlari matni (@zornavo/shared, 4 tilda)
    messages: { ...messages, account: accountMessages[locale], apiErrors: API_ERROR_MESSAGES[locale] },
    timeZone: 'Asia/Tashkent',
  };
});
