import type { FastifyRequest } from 'fastify';
import { requestMeta, resolveClientIp } from './request-meta';

const req = (headers: Record<string, string>, ip = '10.0.0.5') => ({ headers, ip, id: 'r1' }) as unknown as FastifyRequest;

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
  it('requestMeta clientIp ni ishlatadi', () => {
    const r = req({ 'x-device-id': 'device-12345678' });
    (r as { clientIp?: string }).clientIp = '5.6.7.8';
    expect(requestMeta(r)).toMatchObject({ ip: '5.6.7.8', deviceInstallId: 'device-12345678' });
  });
});
