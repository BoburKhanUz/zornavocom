// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      'dist/*',
      '.expo/*',
      'android/*',
      'ios/*',
      'node_modules/*',
      'expo-env.d.ts',
      '.mobile-qa/*',
    ],
  },
  {
    rules: {
      // Loglar faqat src/lib/logger.ts orqali (produksiyada jim).
      'no-console': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.name='localStorage']",
          message:
            'Maxfiy ma’lumot localStorage ga yozilmaydi; lib/secure yoki lib/kvStorage ishlating.',
        },
      ],
      // Tebranish faqat src/lib/haptics.ts orqali (foydalanuvchi sozlamasi va web hisobga olinadi).
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'expo-haptics',
              message: "Haptics faqat '@/lib/haptics' orqali (Sozlamalar → Vibratsiya).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/lib/haptics.ts', '**/*.test.ts', '**/*.test.tsx'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    files: ['src/lib/kvStorage.web.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    // Mobil QA buyruqlari (Node CLI): natija konsolga chiqadi.
    files: ['scripts/**/*.js'],
    languageOptions: { globals: { __dirname: 'readonly', process: 'readonly' } },
    rules: { 'no-console': 'off', 'no-restricted-syntax': 'off' },
  },
  {
    files: ['jest.setup.js', '**/*.test.ts', '**/*.test.tsx'],
    languageOptions: { globals: { jest: 'readonly' } },
  },
]);
