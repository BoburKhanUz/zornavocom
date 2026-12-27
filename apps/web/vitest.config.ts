import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // .tsx komponentlar testlarda (React 19 avtomatik JSX).
  esbuild: { jsx: 'automatic' },
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  test: { environment: 'jsdom', include: ['src/**/*.test.ts'] },
});
