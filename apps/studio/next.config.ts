import path from 'node:path';
import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: path.join(import.meta.dirname, '../../'),
  transpilePackages: ['@zornavo/panel-ui'],
  reactStrictMode: true,
  devIndicators: false,
  poweredByHeader: false,
  allowedDevOrigins: ['artist.localhost', 'leybl.localhost', 'label.localhost', 'admin.localhost'],
  eslint: { ignoreDuringBuilds: true },
  images: { unoptimized: true },
};

export default config;
