import { catalogSitemapUrls, staticSitemapUrls, urlsetXml, xmlResponse } from '@/lib/sitemap';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const file = /^([a-z]+(?:-\d+)?)\.xml$/.exec((await params).name)?.[1];
  if (!file) return new Response(null, { status: 404 });
  const urls = file === 'pages' ? await staticSitemapUrls() : await catalogSitemapUrls(file);
  if (urls === null) return new Response(null, { status: 404 });
  // API vaqtincha ishlamasa bo'sh ro'yxat emas, 503: robot keyinroq qayta keladi, manzillarni o'chirmaydi.
  if (urls === undefined)
    return new Response(null, { status: 503, headers: { 'Retry-After': '300' } });
  return xmlResponse(urlsetXml(urls));
}
