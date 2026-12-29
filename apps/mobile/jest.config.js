/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  setupFiles: ['<rootDir>/jest.setup.js'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup-after-env.js'],
  // react-native komponentlari (ScrollView, KeyboardAvoidingView, svg...) birinchi render paytida dangasa (lazy) yuklanadi —
  // Babel transform keshi sovuq bo'lsa bu test ichida ~2 s oladi. CI'da turbo barcha paketlarni parallel yig'ib/testlab
  // CPU band bo'lganda standart 5 s chegaradan oshib ketadi (flaky timeout). apps/api dagi kabi kengroq chegara.
  testTimeout: 30000,
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@noble|standard-navigation))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  testMatch: [
    '<rootDir>/src/**/*.test.ts',
    '<rootDir>/src/**/*.test.tsx',
    '<rootDir>/tests/**/*.test.ts',
    '<rootDir>/tests/**/*.test.tsx',
    '<rootDir>/modules/*/src/**/*.test.ts',
    '<rootDir>/modules/*/plugin/**/*.test.ts',
  ],
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/app/**'],
};
