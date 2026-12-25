/**
 * Jest — faqat unit testlar (src ichidagi *.spec.ts). E2E testlar (test/*.e2e-spec.ts) Node'ning o'z test
 * runner'ida ishlaydi: Fastify ekotizimidagi faqat-ESM paketlar (cookie@2, path-to-regexp@9) Node 22
 * require(esm) bilan ishlaydi, Jest VM esa ularni yuklay olmaydi.
 * @type {import('jest').Config}
 */

const common = {
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/test/setup-env.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json', diagnostics: false }],
  },
};

module.exports = {
  ...common,
  testTimeout: 30000,
  displayName: 'unit',
  testMatch: ['<rootDir>/src/**/*.spec.ts'],
};
