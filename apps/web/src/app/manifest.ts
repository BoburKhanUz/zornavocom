import { colors } from '@zornavo/brand';
import type { MetadataRoute } from 'next';
import { getTranslations } from 'next-intl/server';

/** PWA manifesti (`/manifest.webmanifest`): o'rnatish, ikonkalar, mavzu ranglari (brend tokenlari). */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const t = await getTranslations('meta');
  return {
    name: 'ZoʻrNavo',
    short_name: 'ZoʻrNavo',
    description: t('description'),
    id: '/',
    start_url: '/?source=pwa',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: colors.bg.primary,
    theme_color: colors.bg.primary,
    categories: ['music', 'entertainment'],
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
