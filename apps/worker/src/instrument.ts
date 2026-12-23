/**
 * Birinchi import (main.ts): xatolarni kuzatish boshqa modullardan oldin sozlanadi. `SENTRY_DSN` bo'sh — hech narsa.
 */
import { initSentry } from './common/observability';

initSentry('zornavo-worker');
