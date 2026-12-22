import { Injectable, OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { parse as parseQs } from 'node:querystring';

/** Webhook yo'lidagi buzilgan JSON — 400 o'rniga handler'ga beriladi (Payme -32700 ni HTTP 200 da kutadi). */
export const INVALID_JSON = Symbol('INVALID_JSON');
const WEBHOOK_PREFIX = '/billing/webhooks/';
const RAW = Symbol('rawBody');

export function rawBodyOf(req: FastifyRequest): string | undefined {
  return (req as unknown as Record<symbol, string | undefined>)[RAW];
}

/**
 * Fastify tana parserlari (faqat billing qo'shimchasi, boshqa yo'llar uchun xatti-harakat o'zgarmaydi):
 * - `application/json`: standart xavfsiz parser (proto/constructor poisoning → xato); webhook yo'llarida xom matn
 *   saqlanadi (Uzum HMAC, payload xeshi) va buzilgan JSON `INVALID_JSON` sifatida uzatiladi;
 * - `application/x-www-form-urlencoded`: faqat `/billing/webhooks/*` (Click SHOP API callback'lari), boshqa yo'llarda 415.
 * Parserlar so'rov vaqtida tanlanadi — `ready()` dan oldin (onModuleInit) ro'yxatdan o'tkaziladi.
 */
@Injectable()
export class BillingBodyParsers implements OnModuleInit {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  onModuleInit(): void {
    const fastify = this.adapterHost.httpAdapter?.getInstance?.() as FastifyInstance | undefined;
    if (!fastify || typeof fastify.addContentTypeParser !== 'function') return;
    const defaultJson = fastify.getDefaultJsonParser('error', 'error');
    fastify.removeContentTypeParser('application/json');
    fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
      const isHook = (req.url ?? '').startsWith(WEBHOOK_PREFIX);
      if (isHook) (req as unknown as Record<symbol, string>)[RAW] = body as string;
      defaultJson(req, body as string, (err, value) => {
        if (err && isHook) return done(null, INVALID_JSON);
        done(err, value);
      });
    });
    if (!fastify.hasContentTypeParser('application/x-www-form-urlencoded')) {
      fastify.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (req, body, done) => {
        // Form tanasi faqat webhook yo'llarida (Click) qabul qilinadi; boshqa yo'llar uchun avvalgidek 415.
        if (!(req.url ?? '').startsWith(WEBHOOK_PREFIX)) {
          const err = Object.assign(new Error('Unsupported Media Type'), { statusCode: 415, code: 'FST_ERR_CTP_INVALID_MEDIA_TYPE' });
          return done(err, undefined);
        }
        (req as unknown as Record<symbol, string>)[RAW] = body as string;
        try {
          done(null, { ...parseQs(body as string) });
        } catch (e) {
          done(e as Error, undefined);
        }
      });
    }
  }
}
