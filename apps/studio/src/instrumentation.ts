/**
 * Server ishga tushganda bir marta: mock sozlamasi noto'g'ri bo'lsa (masalan productionda USE_MOCKS=true
 * ALLOW_MOCKS_IN_PROD'siz) jarayon darhol to'xtaydi — so'rov qabul qilinmaydi (fail closed).
 * Middleware va layout ham har so'rovda xuddi shu tekshiruvni bajaradi (ikkinchi qatlam).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { MockModeRefusedError, readServerRuntimeConfig } = await import('@zornavo/panel-ui/env');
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
