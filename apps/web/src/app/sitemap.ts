import type { MetadataRoute } from 'next';
import { isGuestOpenPath } from '@/lib/guest-access';
import { fetchGuestAccessWeb } from '@/lib/guest-access-server';
import { readServerRuntimeConfig } from '@/lib/runtime-config';
import { SITEMAP_PATHS } from '@/lib/seo';

export const dynamic = 'force-dynamic';

/**
 * "Faqat akkaunt bilan" (`guest_access_web = false`) rejimida katalog sahifalari mehmonga yopiq (middleware ularni
 * `/login` ga yuboradi va `noindex` qo'yadi) — sitemap'da faqat ochiq qoladigan huquqiy sahifalar.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const config = readServerRuntimeConfig();
  const site = config.siteUrl.replace(/\/+$/, '');
  const open = config.useMocks ? true : await fetchGuestAccessWeb(config.apiUrl);
  return SITEMAP_PATHS.filter(({ path }) => open || isGuestOpenPath(path)).map(({ path, priority, changeFrequency }) => ({
    url: `${site}${path === '/' ? '' : path}`,
    changeFrequency,
    priority,
  }));
}
