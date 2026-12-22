import type { FastifyRequest } from 'fastify';
import { parseCidrs } from '../../config/env.schema';
import { requestMeta, resolveClientIp } from './request-meta';

const req = (headers: Record<string, string>, ip = '10.0.0.5', remote?: string) =>
  ({ headers, ip, id: 'r1', socket: remote ? { remoteAddress: remote } : undefined }) as unknown as FastifyRequest;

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
    expect(resolveClientIp(req({ 'cf-connecting-ip': '1.2.3.4' }, '172.18.0.3', '172.18.0.3'), true, trusted)).toBe('1.2.3.4');
    expect(resolveClientIp(req({ 'cf-connecting-ip': '1.2.3.4' }, '1.1.1.1', '::ffff:172.18.4.4'), true, trusted)).toBe('1.2.3.4');
    // To'g'ridan-to'g'ri (proksisiz) kelgan so'rov: sarlavha e'tiborsiz, soket manzili.
    expect(resolveClientIp(req({ 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '1.2.3.4' }, '1.2.3.4', '203.0.113.9'), true, trusted)).toBe('203.0.113.9');
    expect(() => parseCidrs(['not-an-ip/8'])).toThrow();
  });
  it('requestMeta clientIp ni ishlatadi', () => {
    const r = req({ 'x-device-id': 'device-12345678' });
    (r as { clientIp?: string }).clientIp = '5.6.7.8';
    expect(requestMeta(r)).toMatchObject({ ip: '5.6.7.8', deviceInstallId: 'device-12345678' });
  });
});
