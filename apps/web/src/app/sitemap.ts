import type { MetadataRoute } from 'next';
import { readServerRuntimeConfig } from '@/lib/runtime-config';
import { SITEMAP_PATHS } from '@/lib/seo';

export const dynamic = 'force-dynamic';

export default function sitemap(): MetadataRoute.Sitemap {
  const site = readServerRuntimeConfig().siteUrl.replace(/\/+$/, '');
  return SITEMAP_PATHS.map(({ path, priority, changeFrequency }) => ({
    url: `${site}${path === '/' ? '' : path}`,
    changeFrequency,
    priority,
  }));
}
