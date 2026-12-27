import type { Config } from 'tailwindcss';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const preset = require('@zornavo/panel-ui/tailwind-preset');

export default {
  presets: [preset],
  content: ['./src/**/*.{ts,tsx}', '../../packages/panel-ui/src/**/*.{ts,tsx}'],
} satisfies Config;
