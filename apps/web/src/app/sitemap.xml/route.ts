import { indexXml, siteOrigin, sitemapFiles, xmlResponse } from '@/lib/sitemap';

export const dynamic = 'force-dynamic';

/** Sitemap indeksi: statik sahifalar va katalog fayllari (`/sitemaps/<nom>.xml`). */
export async function GET(): Promise<Response> {
  const site = siteOrigin();
  return xmlResponse(indexXml((await sitemapFiles()).map((f) => `${site}/sitemaps/${f}.xml`)));
}
