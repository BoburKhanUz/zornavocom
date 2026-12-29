import path from 'node:path';
import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const isProd = process.env.NODE_ENV === 'production';

/** Xavfsizlik sarlavhalari. CSP esa har so'rovda nonce bilan middleware'da qo'yiladi. */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  {
    key: 'Permissions-Policy',
    // YouTube klip pleyeri (youtube-nocookie iframe) uchun autoplay/fullscreen/PiP shu manbaga ham beriladi.
    value:
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=(), autoplay=(self "https://www.youtube-nocookie.com"), encrypted-media=(self "https://www.youtube-nocookie.com"), fullscreen=(self "https://www.youtube-nocookie.com"), picture-in-picture=(self "https://www.youtube-nocookie.com")',
  },
  ...(isProd
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }]
    : []),
];

/**
 * Mock qatlami build'ga kiradimi (build vaqtidagi konstanta, kodda `process.env.ZORNAVO_MOCKS_COMPILED`).
 * `next dev` — ha; production build — faqat ALLOW_MOCKS_IN_PROD=true bilan (demo stend). Aks holda
 * mock API (soxta SMS kod, demo sessiya) bundle'dan butunlay tushib qoladi.
 */
const mocksCompiled = (phase: string) =>
  phase === PHASE_DEVELOPMENT_SERVER || process.env.ALLOW_MOCKS_IN_PROD === 'true';

const createConfig = (phase: string): NextConfig => ({
  output: 'standalone',
  // Monorepo: standalone chiqishi uchun ildizni ko'rsatamiz
  outputFileTracingRoot: path.join(__dirname, '../../'),
  reactStrictMode: true,
  poweredByHeader: false,
  // Bu robotlarga metama'lumot oqim bilan emas, `<head>` ichida tayyor beriladi:
  // ko'pi JavaScript bajarmaydi. Next standart ro'yxati + Google, AI qidiruv va messenjer botlari.
  htmlLimitedBots:
    /Googlebot|Google-InspectionTool|[\w-]+-Google|Google-[\w-]+|Chrome-Lighthouse|bingbot|BingPreview|msnbot|Slurp|DuckDuckBot|DuckAssistBot|baiduspider|yandex|sogou|applebot|facebookexternalhit|facebookcatalog|meta-external|Twitterbot|TelegramBot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|vkShare|redditbot|tumblr|bitlybot|ia_archiver|GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|Claude-User|Claude-SearchBot|PerplexityBot|Perplexity-User|CCBot|Amazonbot|Bytespider|Yeti/i,
  transpilePackages: ['@zornavo/shared', '@zornavo/brand'],
  experimental: {
    optimizePackageImports: ['lucide-react'],
    // Yaqinda ochilgan sahifaga qaytganda server qayta kutilmaydi. Sahifa tanasi faqat id/tarjima —
    // ma'lumotlar brauzerda TanStack Query orqali alohida yangilanadi.
    staleTimes: { dynamic: 60, static: 300 },
  },
  env: { ZORNAVO_MOCKS_COMPILED: String(mocksCompiled(phase)) },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        source: '/brand/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' },
        ],
      },
    ];
  },
});

const config = (phase: string) => withNextIntl(createConfig(phase));

export default config;
