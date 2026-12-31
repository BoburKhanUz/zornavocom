/** Shaxsiy (kirish talab qiladigan) va texnik sahifalar indekslanmaydi; ommaviy katalog ochiq. */
export const PRIVATE_PATHS = [
  '/account/',
  '/library',
  '/settings',
  '/notifications',
  '/support',
  '/premium/return',
  '/premium/invite',
  '/auth/',
  '/login',
  '/reset-password',
  '/verify-email',
  '/confirm-email',
  '/playlist/shared/',
  '/s/',
];

/**
 * Ommaviy statik sahifalar. Til cookie'da; sitemap har sahifani parametrsiz (x-default) va `?lang=` til
 * manzillari bilan hreflang to'plami ko'rinishida beradi (`lib/hreflang.ts`).
 * Katalog sahifalari alohida fayllarda (`lib/sitemap.ts`). `/search` yo'q: ichki qidiruv natijalari `noindex`.
 */
export const SITEMAP_PATHS: Array<{
  path: string;
  priority: number;
  changeFrequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
}> = [
  { path: '/', priority: 1, changeFrequency: 'daily' },
  { path: '/charts', priority: 0.8, changeFrequency: 'daily' },
  { path: '/genres', priority: 0.7, changeFrequency: 'weekly' },
  { path: '/premium', priority: 0.7, changeFrequency: 'monthly' },
  { path: '/terms', priority: 0.2, changeFrequency: 'yearly' },
  { path: '/privacy', priority: 0.2, changeFrequency: 'yearly' },
  { path: '/cookies', priority: 0.2, changeFrequency: 'yearly' },
  { path: '/copyright', priority: 0.2, changeFrequency: 'yearly' },
  { path: '/community-guidelines', priority: 0.2, changeFrequency: 'yearly' },
  { path: '/advertising-policy', priority: 0.2, changeFrequency: 'yearly' },
  { path: '/how-recommendations-work', priority: 0.2, changeFrequency: 'yearly' },
];
