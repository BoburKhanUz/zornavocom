import type { FastifyRequest } from 'fastify';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  requestId: string;
  deviceInstallId: string | null;
}

import { type BlockList, isIP } from 'node:net';

declare module 'fastify' {
  interface FastifyRequest {
    /** Haqiqiy klient IP (app.factory onRequest hook'ida aniqlanadi). */
    clientIp?: string;
  }
}

const normalize = (ip: string) =>
  ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;

/** Manzil ishonchli proksilar ro'yxatidami. */
export function isTrustedProxy(addr: string | undefined, trusted: BlockList): boolean {
  if (!addr) return false;
  const ip = normalize(addr);
  const family = isIP(ip);
  return family !== 0 && trusted.check(ip, family === 6 ? 'ipv6' : 'ipv4');
}

/**
 * Haqiqiy klient IP. `CF-Connecting-IP` faqat `trustProxy` yoqilgan VA (berilgan bo'lsa) so'rov bevosita
 * `trusted` (TRUSTED_PROXY_CIDRS) dagi proksidan kelganda ishlatiladi; aks holda soket manzili —
 * sarlavhalarni soxtalashtirib rate limit/auditni chetlab bo'lmaydi.
 */
export function resolveClientIp(
  req: FastifyRequest,
  trustProxy: boolean,
  trusted?: BlockList,
): string {
  const socketIp = req.socket?.remoteAddress ? normalize(req.socket.remoteAddress) : undefined;
  const fromTrustedProxy = trustProxy && (!trusted || isTrustedProxy(socketIp, trusted));
  if (!fromTrustedProxy) return socketIp ?? req.ip;
  const cf = req.headers['cf-connecting-ip'];
  if (typeof cf === 'string' && isIP(cf.trim())) return cf.trim();
  return req.ip; // Fastify trustProxy (CIDR ro'yxati) bo'yicha X-Forwarded-For'dan oladi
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
    deviceInstallId:
      typeof device === 'string' && /^[A-Za-z0-9._-]{8,128}$/.test(device) ? device : null,
  };
}
