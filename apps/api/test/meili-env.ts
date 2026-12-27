/**
 * Meilisearch e2e uchun muhit: `TEST_MEILI_URL` (va ixtiyoriy `TEST_MEILI_KEY`) berilgan bo'lsa API shu Meili'ga
 * ulanadi. Ilova modullaridan OLDIN import qilinishi kerak (ConfigModule muhitni import paytida o'qiydi).
 */
if (process.env.TEST_MEILI_URL) {
  process.env.MEILI_URL = process.env.TEST_MEILI_URL;
  process.env.MEILI_MASTER_KEY = process.env.TEST_MEILI_KEY ?? '';
  process.env.MEILI_INDEX_PREFIX = 'zvtest_';
  process.env.MEILI_TIMEOUT_MS = '5000';
}
export const MEILI_AVAILABLE = Boolean(process.env.TEST_MEILI_URL);
