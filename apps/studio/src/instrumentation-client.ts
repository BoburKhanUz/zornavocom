/**
 * Brauzerda gidratatsiyadan oldin: xatolarni kuzatish (NEXT_PUBLIC_SENTRY_DSN bo'sh — SDK yuklanmaydi).
 */
import { initClientObservability } from './lib/observability';

void initClientObservability();
