import type { MetadataRoute } from 'next';
import { isGuestOpenPath } from '@/lib/guest-access';
import { fetchGuestAccessWeb } from '@/lib/guest-access-server';
import { readServerRuntimeConfig } from '@/lib/runtime-config';
import { LOCALES } from '@zornavo/shared';
import { alternateLanguages, localizedPath } from '@/lib/hreflang';
import { SITEMAP_PATHS } from '@/lib/seo';

export const dynamic = 'force-dynamic';

/**
 * "Faqat akkaunt bilan" (`guest_access_web = false`) rejimida katalog sahifalari mehmonga yopiq (middleware ularni
 * `/login` ga yuboradi va `noindex` qo'yadi) — sitemap'da faqat ochiq qoladigan huquqiy sahifalar.
 * Har sahifa: parametrsiz (`x-default`) va 4 til manzili (`?lang=`), har birida to'liq `xhtml:link` hreflang to'plami.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const config = readServerRuntimeConfig();
  const site = config.siteUrl.replace(/\/+$/, '');
  const open = config.useMocks ? true : await fetchGuestAccessWeb(config.apiUrl);
  const abs = (p: string) => `${site}${p === '/' ? '' : p}`;
  return SITEMAP_PATHS.filter(({ path }) => open || isGuestOpenPath(path)).flatMap(
    ({ path, priority, changeFrequency }) => {
      const alternates = { languages: alternateLanguages(path, site) };
      return [null, ...LOCALES].map((locale) => ({
        url: abs(localizedPath(path, locale)),
        changeFrequency,
        priority,
        alternates,
      }));
    },
  );
}
