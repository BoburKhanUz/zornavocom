import { localeAlternates } from '@/lib/hreflang-server';
import { readServerRuntimeConfig } from '@/lib/runtime-config';

/**
 * canonical + hreflang `<link>` teglari (React 19 ularni `<head>` ga ko'taradi). Faqat bosh sahifa uchun:
 * Next metadata API yo'li `/` bo'lgan URL'dan so'rov qismini tashlab yuboradi (`/?lang=ru` → origin), shuning uchun
 * `alternates` u yerda ishlatilmaydi. Boshqa sahifalar `generateMetadata` → `localeAlternates` dan foydalanadi.
 */
export async function AlternateLinks({ path }: { path: string }) {
  const { canonical, languages } = await localeAlternates(path);
  const site = readServerRuntimeConfig().siteUrl.replace(/\/+$/, '');
  const abs = (p: string) => (/^https?:\/\//.test(p) ? p : `${site}${p === '/' ? '' : p}`);
  return (
    <>
      <link rel="canonical" href={abs(canonical)} />
      {Object.entries(languages ?? {}).map(([hreflang, href]) => (
        <link key={hreflang} rel="alternate" hrefLang={hreflang} href={abs(href)} />
      ))}
    </>
  );
}
