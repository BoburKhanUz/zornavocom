import {
  LOCALES,
  SITEMAP_ENDPOINTS,
  SITEMAP_TYPES,
  sitemapIndexSchema,
  sitemapPageSchema,
  AUTH_HEADERS,
  type SitemapType,
} from '@zornavo/shared';
import type { ZodType } from 'zod';
import { isGuestOpenPath } from './guest-access';
import { guestAccessWebOpen } from './guest-access-server';
import { alternateLanguages, localizedPath } from './hreflang';
import { readServerRuntimeConfig, serverApiBaseUrl } from './runtime-config';
import { SITEMAP_PATHS } from './seo';

const API_TIMEOUT_MS = 10_000;

export interface SitemapUrl {
  loc: string;
  lastmod?: string;
  changefreq?: string;
  priority?: number;
  /** hreflang → mutlaq manzil. */
  alternates?: Record<string, string>;
}

export const siteOrigin = () => readServerRuntimeConfig().siteUrl.replace(/\/+$/, '');

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u0008]/g, '');

export function urlsetXml(urls: SitemapUrl[]): string {
  const body = urls
    .map((u) => {
      const alt = Object.entries(u.alternates ?? {})
        .map(([l, h]) => `<xhtml:link rel="alternate" hreflang="${esc(l)}" href="${esc(h)}" />`)
        .join('');
      return (
        `<url><loc>${esc(u.loc)}</loc>${alt}` +
        (u.lastmod ? `<lastmod>${esc(u.lastmod)}</lastmod>` : '') +
        (u.changefreq ? `<changefreq>${u.changefreq}</changefreq>` : '') +
        (u.priority === undefined ? '' : `<priority>${u.priority}</priority>`) +
        '</url>'
      );
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${body}\n</urlset>\n`;
}

export const indexXml = (locs: string[]): string =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locs
    .map((l) => `<sitemap><loc>${esc(l)}</loc></sitemap>`)
    .join('\n')}\n</sitemapindex>\n`;

export const xmlResponse = (xml: string) =>
  new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=600',
    },
  });

/**
 * Statik sahifalar: parametrsiz (`x-default`) va 4 til manzili, har birida to'liq hreflang to'plami.
 * "Faqat akkaunt bilan" rejimida faqat ochiq qoladigan huquqiy sahifalar.
 */
export async function staticSitemapUrls(): Promise<SitemapUrl[]> {
  const site = siteOrigin();
  const open = await guestAccessWebOpen();
  const abs = (p: string) => `${site}${p === '/' ? '' : p}`;
  return SITEMAP_PATHS.filter(({ path }) => open || isGuestOpenPath(path)).flatMap(
    ({ path, priority, changeFrequency }) => {
      const alternates = alternateLanguages(path, site);
      return [null, ...LOCALES].map((locale) => ({
        loc: abs(localizedPath(path, locale)),
        changefreq: changeFrequency,
        priority,
        alternates,
      }));
    },
  );
}

async function fetchApi<T>(path: string, schema: ZodType<T>): Promise<T | null> {
  try {
    const res = await fetch(`${serverApiBaseUrl()}${path}`, {
      headers: { Accept: 'application/json', [AUTH_HEADERS.clientPlatform]: 'web' },
      cache: 'no-store',
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    return res.ok ? schema.parse(await res.json()) : null;
  } catch {
    return null;
  }
}

/** Indeksdagi fayllar: `pages` va katalog (`track-1`, `track-2` …). Katalog o'qilmasa statik qismi baribir beriladi. */
export async function sitemapFiles(): Promise<string[]> {
  const files = ['pages'];
  if (readServerRuntimeConfig().useMocks || !(await guestAccessWebOpen())) return files;
  const index = await fetchApi(SITEMAP_ENDPOINTS.index, sitemapIndexSchema);
  if (!index) return files;
  for (const type of SITEMAP_TYPES) {
    const pages = Math.ceil((index.counts[type] ?? 0) / index.pageSize);
    for (let p = 1; p <= pages; p++) files.push(`${type}-${p}`);
  }
  return files;
}

const FILE_RE = new RegExp(`^(${SITEMAP_TYPES.join('|')})-([1-9]\\d{0,2})$`);

/**
 * Bitta katalog fayli. Til variantlari bu yerda takrorlanmaydi: hreflang har sahifaning `<head>` ida to'liq bor.
 * `null` — bunday fayl yo'q; `undefined` — API vaqtincha javob bermadi.
 */
export async function catalogSitemapUrls(name: string): Promise<SitemapUrl[] | null | undefined> {
  const m = FILE_RE.exec(name);
  if (!m || !(await guestAccessWebOpen())) return null;
  const type = m[1] as SitemapType;
  const page = await fetchApi(SITEMAP_ENDPOINTS.page(type, Number(m[2])), sitemapPageSchema);
  if (!page) return undefined;
  const site = siteOrigin();
  return page.items.map((i) => ({
    loc: `${site}/${type}/${encodeURIComponent(i.ref)}`,
    lastmod: i.updatedAt,
  }));
}
