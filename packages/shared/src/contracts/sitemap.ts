/**
 * Sitemap manbasi (`zornavo.com/sitemap.xml`): ommaviy, mehmon ko'ra oladigan va bo'sh bo'lmagan katalog sahifalari.
 * Faqat ID va oxirgi o'zgarish vaqti — foydalanuvchi ma'lumoti yo'q. Foydalanuvchi pleylistlari kirmaydi.
 */
import { z } from 'zod';

export const SITEMAP_TYPES = ['track', 'album', 'artist', 'playlist', 'genre', 'video'] as const;
export type SitemapType = (typeof SITEMAP_TYPES)[number];

/** Bitta sitemap faylidagi eng ko'p manzil (protokol chegarasi — 50 000 manzil / 50 MB). */
export const SITEMAP_PAGE_SIZE = 10_000;

/** `GET /sitemap` — har tur bo'yicha sahifalar soni (indeks uchun). */
export const sitemapIndexSchema = z.object({
  pageSize: z.number().int().positive(),
  counts: z.record(z.enum(SITEMAP_TYPES), z.number().int().nonnegative()),
});
export type SitemapIndex = z.infer<typeof sitemapIndexSchema>;

/** `GET /sitemap/:type?page=1`. `ref` — sahifa manzilidagi kanonik qiymat (video — slug, qolganlari — UUID). */
export const sitemapPageSchema = z.object({
  items: z.array(z.object({ ref: z.string(), updatedAt: z.string() })),
});
export type SitemapPage = z.infer<typeof sitemapPageSchema>;

export const sitemapPageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const SITEMAP_ENDPOINTS = {
  index: '/sitemap',
  page: (type: SitemapType, page: number) => `/sitemap/${type}?page=${page}`,
} as const;
