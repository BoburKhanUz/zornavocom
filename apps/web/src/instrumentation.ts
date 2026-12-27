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
    // Xatolarni kuzatish (SENTRY_DSN bo'sh — o'chiq). Xato bo'lsa ham server ishga tushadi.
    const { initServerObservability } = await import('./lib/observability-server');
    await initServerObservability().catch((e: unknown) =>
      console.warn('[zornavo] Sentry ishga tushmadi', e instanceof Error ? e.message : e),
    );
  }
}

/** Server komponent / route handler xatolari (Next.js hook). Faqat Node.js runtime; SDK o'chiq bo'lsa — no-op. */
export async function onRequestError(
  ...args: Parameters<typeof import('./lib/observability-server').captureServerRequestError>
) {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { captureServerRequestError } = await import('./lib/observability-server');
  captureServerRequestError(...args);
}
