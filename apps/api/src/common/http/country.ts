import type { FastifyRequest } from 'fastify';

/**
 * Klient mamlakati (ISO 3166-1 alpha-2). `CF-IPCountry` faqat TRUST_PROXY yoqilganda (Cloudflare → Traefik orqali)
 * hisobga olinadi — aks holda sarlavhani klient soxtalashtira oladi. Topilmasa `fallback` (users.country_code).
 */
export function requestCountry(
  req: FastifyRequest,
  trustProxy: boolean,
  fallback?: string | null,
): string | null {
  if (trustProxy) {
    const h = req.headers['cf-ipcountry'];
    if (typeof h === 'string' && /^[A-Z]{2}$/.test(h) && h !== 'XX' && h !== 'T1') return h;
  }
  return fallback && /^[A-Z]{2}$/.test(fallback) ? fallback : null;
}
