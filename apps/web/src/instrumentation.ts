/**
 * Server ishga tushganda bir marta: mock sozlamasi noto'g'ri bo'lsa (masalan productionda
 * NEXT_PUBLIC_USE_MOCKS=true ALLOW_MOCKS_IN_PROD'siz) jarayon darhol to'xtaydi (fail closed).
 * Middleware va layout ham har so'rovda xuddi shu tekshiruvni bajaradi (ikkinchi qatlam).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { readServerRuntimeConfig } = await import('./lib/runtime-config');
    const { MockModeRefusedError } = await import('./lib/mock-guard');
    try {
      readServerRuntimeConfig();
    } catch (e) {
      if (e instanceof MockModeRefusedError) {
        console.error(`[zornavo] FATAL: ${e.message}`);
        process.exit(1);
      }
      throw e;
    }
  }
}
