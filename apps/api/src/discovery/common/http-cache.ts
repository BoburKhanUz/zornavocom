import type { FastifyReply, FastifyRequest } from 'fastify';
import { createHash } from 'node:crypto';

export interface HttpCachePolicy {
  /** Brauzer keshi (soniya). */
  maxAge: number;
  /** CDN (Cloudflare) keshi — faqat shaxsiy bo'lmagan javoblar uchun. */
  sMaxAge: number;
  /** Eskirgan javobni fonda yangilash oynasi (CDN). */
  staleWhileRevalidate?: number;
  /** Javob foydalanuvchiga bog'liq (liked, tavsiyalar, hideExplicit) — `private`, CDN keshlamaydi. */
  personalised: boolean;
}

export const weakEtag = (payload: string) =>
  `W/"${createHash('sha1').update(payload).digest('base64url').slice(0, 27)}"`;

/** `If-None-Match` ro'yxatida ETag bormi (`*` ham). */
export function etagMatches(header: string | string[] | undefined, etag: string): boolean {
  const raw = Array.isArray(header) ? header.join(',') : header;
  if (!raw) return false;
  const strip = (t: string) => t.trim().replace(/^W\//, '');
  return raw.split(',').some((t) => t.trim() === '*' || strip(t) === strip(etag));
}

export function cacheControlValue(p: HttpCachePolicy): string {
  if (p.personalised) return `private, max-age=${Math.min(p.maxAge, 60)}, must-revalidate`;
  const parts = ['public', `max-age=${p.maxAge}`, `s-maxage=${p.sMaxAge}`];
  if (p.staleWhileRevalidate) parts.push(`stale-while-revalidate=${p.staleWhileRevalidate}`);
  return parts.join(', ');
}

/**
 * JSON javobini ETag va Cache-Control bilan yuboradi; `If-None-Match` mos kelsa 304 (tanasiz).
 * Cloudflare uchun: ommaviy javoblar `s-maxage` bilan keshlanadi. `Vary` — til/hudud/avtorizatsiya bo'yicha
 * farqlanadi; Cloudflare `Vary` ni (Accept-Encoding'dan tashqari) hisobga olmagani uchun kesh qoidasi
 * Authorization/auth-cookie bo'lgan so'rovlarni chetlab o'tishi kerak (docs: apps/api/src/discovery/README.md).
 */
export function sendCached(
  req: FastifyRequest,
  reply: FastifyReply,
  body: unknown,
  policy: HttpCachePolicy,
): FastifyReply {
  const payload = JSON.stringify(body);
  const etag = weakEtag(payload);
  void reply.header('ETag', etag);
  void reply.header('Cache-Control', cacheControlValue(policy));
  void reply.header(
    'Vary',
    'Accept-Language, Authorization, Cookie, CF-IPCountry, X-Client-Platform',
  );
  if (etagMatches(req.headers['if-none-match'], etag)) return reply.status(304).send();
  return reply.status(200).header('Content-Type', 'application/json; charset=utf-8').send(payload);
}
