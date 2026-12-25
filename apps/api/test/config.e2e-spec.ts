/**
 * Muhit sozlamalariga bog'liq xavfsizlik testlari (alohida jarayon — env app yuklanishidan OLDIN o'rnatiladi):
 * - L3/L10: Swagger'ning yumshoq CSP'si ('unsafe-inline') faqat /docs'da, qolgan javoblarda qat'iy CSP.
 * - M4: admin API alohida hostda — host-only `__Host-` cookie'lar; asosiy domen cookie'si u yerda ishlamaydi.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AUTH_COOKIES, AUTH_HEADERS } from '@zornavo/shared';
import type { Inject } from './utils';

process.env.SWAGGER_ENABLED = 'true';
process.env.COOKIE_SECURE = 'true';
process.env.COOKIE_DOMAIN = '.zornavo.test';
process.env.ADMIN_API_HOST = 'admin-api.zornavo.test';
process.env.ADMIN_COOKIE_DOMAIN = '';

describe("Konfiguratsiyaga bog'liq himoya", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let lastOtp: (app: NestFastifyApplication, phone: string) => string;

  before(async () => {
    const utils = await import('./utils');
    await utils.flushRedis();
    app = await utils.bootApp();
    http = utils.injector(app);
    lastOtp = utils.lastOtp;
    const { PrismaService } = await import('../src/prisma/prisma.service');
    await utils.resetDb(app.get(PrismaService));
  });

  after(async () => {
    await app?.close();
  });

  it("L10: 'unsafe-inline' CSP faqat Swagger (/docs) yo'lida", async () => {
    const docs = await http({ method: 'GET', url: '/docs' });
    expect(docs.statusCode).toBe(200);
    expect(String(docs.headers['content-security-policy'])).toContain("'unsafe-inline'");
    const health = await http({ method: 'GET', url: '/health' });
    const csp = String(health.headers['content-security-policy']);
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("M4: admin API hostida host-only __Host- cookie'lar; asosiy domen cookie'si u yerda qabul qilinmaydi", async () => {
    const login = async (phone: string, host: string) => {
      await http({
        method: 'POST',
        url: '/auth/phone/request',
        payload: { phone },
        headers: { host },
        remoteAddress: `10.66.0.${phone.slice(-1)}`,
      });
      return http({
        method: 'POST',
        url: '/auth/phone/verify',
        payload: { phone, code: lastOtp(app, phone) },
        headers: { host, [AUTH_HEADERS.transport]: 'cookie' },
        remoteAddress: `10.66.0.${phone.slice(-1)}`,
      });
    };
    const adminRes = await login('+998903000001', 'admin-api.zornavo.test');
    const adminCookies = ([] as string[]).concat(adminRes.headers['set-cookie'] as string[]);
    const at = adminCookies.find((c) => c.startsWith(`__Host-${AUTH_COOKIES.access}=`));
    expect(at).toBeDefined();
    expect(at).not.toMatch(/Domain=/i);
    expect(at).toMatch(/Secure/i);
    expect(at).toMatch(/Path=\//);
    expect(adminCookies.find((c) => c.startsWith(`__Host-${AUTH_COOKIES.csrf}=`))).toBeDefined();
    expect(adminCookies.find((c) => c.startsWith(`__Secure-${AUTH_COOKIES.refresh}=`))).toMatch(
      /Path=\/auth/,
    );

    const jar = Object.fromEntries(adminRes.cookies.map((c) => [c.name, c.value]));
    expect(
      (
        await http({
          method: 'GET',
          url: '/me',
          headers: { host: 'admin-api.zornavo.test' },
          cookies: jar,
        })
      ).statusCode,
    ).toBe(200);

    // Asosiy domen (.zornavo.test) cookie'lari admin hostda e'tiborsiz.
    const webRes = await login('+998903000002', 'zornavo.test');
    const webCookies = ([] as string[]).concat(webRes.headers['set-cookie'] as string[]);
    expect(webCookies.find((c) => c.startsWith(`${AUTH_COOKIES.access}=`))).toMatch(
      /Domain=\.zornavo\.test/i,
    );
    const webJar = Object.fromEntries(webRes.cookies.map((c) => [c.name, c.value]));
    expect(
      (
        await http({
          method: 'GET',
          url: '/me',
          headers: { host: 'zornavo.test' },
          cookies: webJar,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await http({
          method: 'GET',
          url: '/me',
          headers: { host: 'admin-api.zornavo.test' },
          cookies: webJar,
        })
      ).statusCode,
    ).toBe(401);
  });
});
