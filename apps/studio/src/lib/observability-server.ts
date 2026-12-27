/**
 * Server (Node.js runtime) xatolarini kuzatish: instrumentation.ts `register` va `onRequestError` dan chaqiriladi.
 * `SENTRY_DSN` (yoki NEXT_PUBLIC_SENTRY_DSN) bo'sh — SDK ishga tushmaydi, hech narsa yuborilmaydi.
 */
import { sentryBaseOptions, serverSentryConfig } from './observability';

type SentryServer = typeof import('@sentry/nextjs');
let sentry: SentryServer | null = null;

export async function initServerObservability(
  env: Record<string, string | undefined> = process.env,
  load: () => Promise<SentryServer> = () => import('@sentry/nextjs'),
): Promise<boolean> {
  const cfg = serverSentryConfig(env);
  if (!cfg) return false;
  const Sentry = await load();
  Sentry.init(sentryBaseOptions(cfg));
  sentry = Sentry;
  return true;
}

/** Next.js `onRequestError` (server komponent/route xatolari). O'chiq bo'lsa — no-op. */
export function captureServerRequestError(
  ...args: Parameters<SentryServer['captureRequestError']>
): void {
  sentry?.captureRequestError(...args);
}

/** Faqat testlar uchun. */
export function __resetServerObservability(): void {
  sentry = null;
}
