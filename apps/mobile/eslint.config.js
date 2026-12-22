// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*', 'android/*', 'ios/*', 'node_modules/*', 'expo-env.d.ts'],
  },
  {
    rules: {
      // Loglar faqat src/lib/logger.ts orqali (produksiyada jim).
      'no-console': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.name='localStorage']",
          message: 'Maxfiy ma’lumot localStorage ga yozilmaydi; lib/secure yoki lib/kvStorage ishlating.',
        },
      ],
    },
  },
  {
    files: ['src/lib/kvStorage.web.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    files: ['jest.setup.js', '**/*.test.ts', '**/*.test.tsx'],
    languageOptions: { globals: { jest: 'readonly' } },
  },
]);
