import Fastify, { type FastifyRequest } from 'fastify';
import { parseCidrs } from '../../config/env.schema';
import { requestMeta, resolveClientIp } from './request-meta';

const req = (headers: Record<string, string>, ip = '10.0.0.5', remote?: string) =>
  ({
    headers,
    ip,
    id: 'r1',
    socket: remote ? { remoteAddress: remote } : undefined,
  }) as unknown as FastifyRequest;

describe('resolveClientIp', () => {
  it("trustProxy=false: CF-Connecting-IP e'tiborsiz (soxtalashtirib bo'lmaydi)", () => {
    expect(resolveClientIp(req({ 'cf-connecting-ip': '1.2.3.4' }), false)).toBe('10.0.0.5');
  });
  it('trustProxy=true: CF-Connecting-IP ishlatiladi', () => {
    expect(resolveClientIp(req({ 'cf-connecting-ip': '1.2.3.4' }), true)).toBe('1.2.3.4');
    expect(resolveClientIp(req({ 'cf-connecting-ip': '2001:db8::1' }), true)).toBe('2001:db8::1');
  });
  it("yaroqsiz qiymat bo'lsa soket/proksi IP", () => {
    expect(resolveClientIp(req({ 'cf-connecting-ip': 'evil, 1.1.1.1' }), true)).toBe('10.0.0.5');
  });
  it('L8: TRUSTED_PROXY_CIDRS — CF-Connecting-IP faqat ishonchli proksidan kelganda', () => {
    const trusted = parseCidrs(['172.18.0.0/16', '10.0.0.5']);
    expect(
      resolveClientIp(
        req({ 'cf-connecting-ip': '1.2.3.4' }, '172.18.0.3', '172.18.0.3'),
        true,
        trusted,
      ),
    ).toBe('1.2.3.4');
    expect(
      resolveClientIp(
        req({ 'cf-connecting-ip': '1.2.3.4' }, '1.1.1.1', '::ffff:172.18.4.4'),
        true,
        trusted,
      ),
    ).toBe('1.2.3.4');
    // To'g'ridan-to'g'ri (proksisiz) kelgan so'rov: sarlavha e'tiborsiz, soket manzili.
    expect(
      resolveClientIp(
        req(
          { 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '1.2.3.4' },
          '1.2.3.4',
          '203.0.113.9',
        ),
        true,
        trusted,
      ),
    ).toBe('203.0.113.9');
    expect(() => parseCidrs(['not-an-ip/8'])).toThrow();
  });
  it('requestMeta clientIp ni ishlatadi', () => {
    const r = req({ 'x-device-id': 'device-12345678' });
    (r as { clientIp?: string }).clientIp = '5.6.7.8';
    expect(requestMeta(r)).toMatchObject({ ip: '5.6.7.8', deviceInstallId: 'device-12345678' });
  });
});

/**
 * Umumiy server EDGE rejimi (infra/prod/compose.edge.yml): klient -> edge Caddy (172.18.x, edge_default) ->
 * Traefik (172.30.10.2) -> API. Caddy X-Forwarded-For'ni bitta klient IP'si bilan almashtiradi, Traefik esa
 * Caddy manzilini qo'shadi: API'ga `XFF: <klient>, <caddy>` keladi. Haqiqiy Fastify trustProxy bilan tekshiriladi.
 */
describe('resolveClientIp — edge Caddy rejimi (haqiqiy Fastify trustProxy)', () => {
  // Traefik o'rnida loopback (haqiqiy TCP ulanish; inject() Jest'da ESM sababli ishlamaydi).
  const TRAEFIK = '127.0.0.1';
  const CADDY = '172.18.0.2';

  async function clientIpVia(cidrs: string[], headers: Record<string, string>) {
    const app = Fastify({ trustProxy: cidrs });
    const trusted = parseCidrs(cidrs);
    app.get('/ip', async (r) => ({ ip: resolveClientIp(r, true, trusted) }));
    try {
      const addr = await app.listen({ host: TRAEFIK, port: 0 });
      const res = await fetch(`${addr}/ip`, { headers });
      return ((await res.json()) as { ip: string }).ip;
    } finally {
      await app.close();
    }
  }

  const edgeCidrs = [`${TRAEFIK}/32`, '172.18.0.0/16']; // compose.edge.yml standarti: Traefik IP + EDGE_PROXY_CIDRS

  it('EDGE_CLOUDFLARE=false: klient IP X-Forwarded-For (Caddy hop ishonchli)', async () => {
    expect(await clientIpVia(edgeCidrs, { 'x-forwarded-for': `198.51.100.10, ${CADDY}` })).toBe(
      '198.51.100.10',
    );
  });

  it("EDGE_PROXY_CIDRS ishonchli bo'lmasa Caddy manzili olinardi (shuning uchun compose.edge.yml uni qo'shadi)", async () => {
    expect(
      await clientIpVia([`${TRAEFIK}/32`], { 'x-forwarded-for': `198.51.100.10, ${CADDY}` }),
    ).toBe(CADDY);
  });

  it("EDGE_CLOUDFLARE=true: CF-Connecting-IP (Caddy uni faqat Cloudflare manzilidan kelganda o'tkazadi)", async () => {
    expect(
      await clientIpVia(edgeCidrs, {
        'cf-connecting-ip': '203.0.113.77',
        'x-forwarded-for': `203.0.113.77, ${CADDY}`,
      }),
    ).toBe('203.0.113.77');
  });

  it("ishonchsiz manbadan kelgan so'rov: sarlavhalar e'tiborsiz, soket manzili", async () => {
    expect(
      await clientIpVia(['10.9.9.9/32', '172.18.0.0/16'], {
        'cf-connecting-ip': '1.2.3.4',
        'x-forwarded-for': '1.2.3.4',
      }),
    ).toBe(TRAEFIK);
  });
});
