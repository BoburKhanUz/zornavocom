import path from 'node:path';
import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

/**
 * Mock qatlami build'ga kiradimi (build vaqtidagi konstanta, kod ichida `process.env.ZORNAVO_MOCKS_COMPILED`).
 * `next dev` — ha; production build — faqat ALLOW_MOCKS_IN_PROD=true bilan (demo stend). Aks holda
 * mock modullari (soxta OTP/TOTP, persona sessiyasi) bundle'dan butunlay tushib qoladi.
 */
const mocksCompiled = (phase: string) => phase === PHASE_DEVELOPMENT_SERVER || process.env.ALLOW_MOCKS_IN_PROD === 'true';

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
});

export default createConfig;
