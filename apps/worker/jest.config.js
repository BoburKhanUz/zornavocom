/**
 * Unit testlar: src/**\/*.spec.ts. Integratsiya testlari (haqiqiy ffmpeg, Postgres, Redis, S3):
 * test/**\/*.int-spec.ts — kerakli vositalar bo'lmasa o'zini o'tkazib yuboradi (skip, sababi bilan).
 * @type {import('jest').Config}
 */
const transform = {
  '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json', diagnostics: false }],
};

module.exports = {
  // Integratsiya testlari (ffmpeg) uzoq ishlaydi; `testTimeout` faqat global darajada qo'llab-quvvatlanadi.
  testTimeout: 180000,
  projects: [
    {
      displayName: 'unit',
      testEnvironment: 'node',
      transform,
      setupFiles: ['<rootDir>/test/setup-env.ts'],
      testMatch: ['<rootDir>/src/**/*.spec.ts'],
    },
    {
      displayName: 'integration',
      testEnvironment: 'node',
      transform,
      setupFiles: ['<rootDir>/test/setup-env.ts'],
      testMatch: ['<rootDir>/test/**/*.int-spec.ts'],
    },
  ],
};
