import { cookies, headers } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { API_ERROR_MESSAGES, VALIDATION_MESSAGES } from '@zornavo/shared';
import { accountMessages } from '../components/account/i18n';
import { presaleMessages } from '../components/presale/i18n';
import { LANG_HEADER, parseLangParam } from '../lib/hreflang';
import { LOCALE_COOKIE, isLocale, negotiateLocale } from './config';

/**
 * Til cookie'da saqlanadi (zornavo.com/artist/... — barcha tillar uchun bitta manzil). Ustuvorlik: `?lang=`
 * (middleware sarlavhaga yozadi; hreflang manzillari robotlar uchun) → cookie → Accept-Language.
 */
export default getRequestConfig(async () => {
  const h = await headers();
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale =
    parseLangParam(h.get(LANG_HEADER)) ??
    (isLocale(cookieLocale) ? cookieLocale : negotiateLocale(h.get('accept-language')));
  const messages = (await import(`../messages/${locale}.json`)).default;
  return {
    locale,
    // `apiErrors.*` — API'ning barcha xato kodlari matni; `validationCodes.*` — umumiy validatsiya kodlari
    // `presale.*` — "Erta tinglash" (bosh sahifa, trek, profil va presale sahifalarida kerak).
    // (Zod `message` / API `VALIDATION_ERROR.details[].message`), ikkalasi ham @zornavo/shared'dan, 4 tilda.
    messages: {
      ...messages,
      account: accountMessages[locale],
      presale: presaleMessages[locale],
      apiErrors: API_ERROR_MESSAGES[locale],
      validationCodes: VALIDATION_MESSAGES[locale],
    },
    timeZone: 'Asia/Tashkent',
  };
});
