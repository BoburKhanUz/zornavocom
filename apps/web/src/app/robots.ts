import type { MetadataRoute } from 'next';
import { readServerRuntimeConfig } from '@/lib/runtime-config';
import { PRIVATE_PATHS } from '@/lib/seo';

export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  const site = readServerRuntimeConfig().siteUrl.replace(/\/+$/, '');
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: PRIVATE_PATHS }],
    sitemap: `${site}/sitemap.xml`,
    host: site,
  };
}
