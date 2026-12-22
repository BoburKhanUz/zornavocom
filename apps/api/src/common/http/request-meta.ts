import type { FastifyRequest } from 'fastify';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  requestId: string;
  deviceInstallId: string | null;
}

import { isIP } from 'node:net';

declare module 'fastify' {
  interface FastifyRequest {
    /** Haqiqiy klient IP (app.factory onRequest hook'ida aniqlanadi). */
    clientIp?: string;
  }
}

/**
 * Haqiqiy klient IP. Faqat `trustProxy` yoqilganda (ilova Cloudflare → Traefik ortida, to'g'ridan-to'g'ri
 * kirish yopiq) `CF-Connecting-IP` ga ishoniladi; aks holda soket manzili (sarlavhalarni soxtalashtirib bo'lmaydi).
 */
export function resolveClientIp(req: FastifyRequest, trustProxy: boolean): string {
  if (trustProxy) {
    const cf = req.headers['cf-connecting-ip'];
    if (typeof cf === 'string' && isIP(cf.trim())) return cf.trim();
  }
  return req.ip; // trustProxy=true bo'lsa Fastify X-Forwarded-For'dan oladi
}

export function clientIp(req: FastifyRequest): string | null {
  return req.clientIp ?? req.ip ?? null;
}

/** IP, user agent, so'rov ID, qurilma ID. */
export function requestMeta(req: FastifyRequest): RequestMeta {
  const ip = clientIp(req);
  const ua = req.headers['user-agent'];
  const device = req.headers['x-device-id'];
  return {
    ip,
    userAgent: typeof ua === 'string' ? ua.slice(0, 512) : null,
    requestId: String(req.id),
    deviceInstallId: typeof device === 'string' && /^[A-Za-z0-9._-]{8,128}$/.test(device) ? device : null,
  };
}
