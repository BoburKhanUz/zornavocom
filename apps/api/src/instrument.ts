/**
 * Birinchi import (main.ts): xatolarni kuzatish boshqa modullar yuklanishidan oldin sozlanadi.
 * `SENTRY_DSN` bo'sh — hech narsa qilmaydi.
 */
import { initSentry } from './common/observability/sentry';

initSentry('zornavo-api');
