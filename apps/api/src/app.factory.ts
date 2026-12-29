import fastifyCookie from '@fastify/cookie';
import fastifyHelmet from '@fastify/helmet';
import { NestFactory } from '@nestjs/core';
import { AUTH_HEADERS, STREAM_KEY_TOKEN_HEADER } from '@zornavo/shared';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { LoadShedder } from './common/http/load-shed';
import { resolveClientIp } from './common/http/request-meta';
import { parseCidrs, validateEnv } from './config/env.schema';
import { MetricsService } from './metrics/metrics.service';

/** Ilovani yaratadi va sozlaydi (main.ts va e2e testlar uchun umumiy). */
export async function createApp(opts: { logger?: boolean } = {}): Promise<NestFastifyApplication> {
  const env = validateEnv(process.env);
  const trustedProxies = env.TRUSTED_PROXY_CIDRS.length
    ? parseCidrs(env.TRUSTED_PROXY_CIDRS)
    : undefined;
  const adapter = new FastifyAdapter({
    // To'xtash paytida ochiq ulanishdan kelgan oxirgi so'rovlar 503 emas, javob oladi (Redis/baza hali ochiq — main.ts).
    return503OnClosing: false,
    // CIDR ro'yxati berilsa X-Forwarded-For faqat shu proksilardan kelgan hop'lar uchun hisobga olinadi.
    trustProxy: env.TRUST_PROXY
      ? env.TRUSTED_PROXY_CIDRS.length
        ? env.TRUSTED_PROXY_CIDRS
        : true
      : false,
    bodyLimit: env.BODY_LIMIT_BYTES,
    genReqId: (req: { headers: Record<string, string | string[] | undefined> }) => {
      const h = req.headers['x-request-id'];
      return typeof h === 'string' && /^[\w-]{8,64}$/.test(h) ? h : randomUUID();
    },
  });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
    bufferLogs: true,
    abortOnError: false,
  });
  if (opts.logger !== false) app.useLogger(app.get(Logger));

  const fastify = app.getHttpAdapter().getInstance();
  fastify.decorateRequest('clientIp', undefined);
  fastify.addHook('onRequest', async (req) => {
    req.clientIp = resolveClientIp(req, env.TRUST_PROXY, trustedProxies);
  });
  const metrics = app.get(MetricsService);
  // Yuk tashlash birinchi hook'lardan: rad etiladigan so'rov uchun keyingi ish (auth, DB) bajarilmaydi.
  new LoadShedder({
    enabled: env.LOAD_SHED_ENABLED,
    maxEventLoopDelayMs: env.LOAD_SHED_MAX_EVENT_LOOP_DELAY_MS,
    maxInFlight: env.LOAD_SHED_MAX_IN_FLIGHT,
    retryAfterSec: env.LOAD_SHED_RETRY_AFTER_SEC,
    sampleMs: env.LOAD_SHED_SAMPLE_MS,
    onShed: (reason) => metrics.loadShed.inc({ reason }),
  }).register(fastify);
  fastify.addHook('onResponse', async (req, reply) => {
    const route = req.routeOptions?.url ?? 'unmatched'; // shablon (/tracks/:id), kardinallik past
    if (route === '/metrics') return;
    metrics.observe(req.method, route, reply.statusCode, reply.elapsedTime / 1000);
  });

  await app.register(fastifyCookie);
  await app.register(fastifyHelmet, {
    // API JSON qaytaradi: qat'iy CSP. Swagger UI'ning inline skriptlari uchun yumshoqroq CSP faqat /docs'da (pastda).
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        scriptSrc: ["'none'"],
        styleSrc: ["'none'"],
        imgSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-site' },
    hsts:
      env.NODE_ENV === 'production'
        ? { maxAge: 31_536_000, includeSubDomains: true, preload: true }
        : false,
  });

  const origins = new Set(env.CORS_ORIGINS);
  app.enableCors({
    origin: (origin, cb) => cb(null, !origin || origins.has(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      AUTH_HEADERS.csrf,
      AUTH_HEADERS.transport,
      AUTH_HEADERS.deviceId,
      AUTH_HEADERS.requestId,
      AUTH_HEADERS.clientPlatform,
      'Accept-Language',
      STREAM_KEY_TOKEN_HEADER,
    ],
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
    maxAge: 600,
  });

  app.useGlobalFilters(new AllExceptionsFilter(env.NODE_ENV !== 'production'));

  // Productionda Swagger faqat aniq ruxsat bilan (env sxemasi ham tekshiradi).
  const swaggerOn =
    env.SWAGGER_ENABLED && (env.NODE_ENV !== 'production' || env.SWAGGER_ALLOW_IN_PROD);
  if (swaggerOn) {
    fastify.addHook('onSend', async (req, reply, payload) => {
      if (req.url === '/docs' || req.url.startsWith('/docs/')) {
        void reply.header(
          'content-security-policy',
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; frame-ancestors 'none'",
        );
      }
      return payload;
    });
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('ZoʻrNavo API')
        .setDescription(
          'ZoʻrNavo musiqa platformasi API. Xatolar: `{ statusCode, code, message, details? }`.',
        )
        .setVersion('0.1.0')
        .addBearerAuth()
        .build(),
    );
    SwaggerModule.setup('docs', app, doc, { jsonDocumentUrl: 'docs/openapi.json' });
  }
  return app;
}
