import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Komponent testlari (renderToStaticMarkup) uchun: tsconfig 'preserve' — vitest'da React 17+ JSX runtime.
  esbuild: { jsx: 'automatic' },
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
