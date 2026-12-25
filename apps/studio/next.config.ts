import path from 'node:path';
import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

/**
 * Mock qatlami build'ga kiradimi (build vaqtidagi konstanta, kod ichida `process.env.ZORNAVO_MOCKS_COMPILED`).
 * `next dev` — ha; production build — faqat ALLOW_MOCKS_IN_PROD=true bilan (demo stend). Aks holda
 * mock modullari (soxta OTP/TOTP, persona sessiyasi) bundle'dan butunlay tushib qoladi.
 */
const mocksCompiled = (phase: string) =>
  phase === PHASE_DEVELOPMENT_SERVER || process.env.ALLOW_MOCKS_IN_PROD === 'true';

/**
 * SEC2-N06: CSP'siz statik xavfsizlik sarlavhalari BARCHA javoblarga (statik fayllar, prefetch, health ham).
 * Nonce'li CSP va shu sarlavhalar middleware'da ham qo'yiladi (bir xil qiymat, middleware ustun).
 * Qiymatlar `@zornavo/panel-ui/security` `securityHeaders()` bilan bir xil (test tekshiradi).
 */
export const staticSecurityHeaders = (isDev: boolean) => [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  ...(isDev
    ? []
    : [
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
      ]),
];

const createConfig = (phase: string): NextConfig => ({
  output: 'standalone',
  outputFileTracingRoot: path.join(import.meta.dirname, '../../'),
  transpilePackages: ['@zornavo/panel-ui'],
  reactStrictMode: true,
  devIndicators: false,
  poweredByHeader: false,
  allowedDevOrigins: ['artist.localhost', 'leybl.localhost', 'label.localhost', 'admin.localhost'],
  eslint: { ignoreDuringBuilds: true },
  images: { unoptimized: true },
  env: { ZORNAVO_MOCKS_COMPILED: String(mocksCompiled(phase)) },
  async headers() {
    return [
      { source: '/:path*', headers: staticSecurityHeaders(process.env.NODE_ENV !== 'production') },
    ];
  },
});

export default createConfig;
