import { isInternalRead } from './app-throttler.guard';

const req = (o: {
  method?: string;
  headers?: Record<string, string>;
  ip?: string;
}): Parameters<typeof isInternalRead>[0] => ({
  method: o.method ?? 'GET',
  headers: o.headers ?? {},
  socket: { remoteAddress: o.ip ?? '172.20.0.5' },
});

describe('isInternalRead (web SSR limiti)', () => {
  it("ichki tarmoqdan, proksi sarlavhasisiz o'qish — ha", () => {
    expect(isInternalRead(req({}))).toBe(true);
    expect(isInternalRead(req({ ip: '::ffff:10.0.0.7' }))).toBe(true);
  });

  it("proksi orqali kelgan tashqi so'rov — yo'q", () => {
    expect(isInternalRead(req({ headers: { 'x-forwarded-for': '203.0.113.9' } }))).toBe(false);
    expect(isInternalRead(req({ headers: { 'cf-connecting-ip': '203.0.113.9' } }))).toBe(false);
  });

  it("yozish, sessiyali yoki ommaviy manzildan so'rov — yo'q", () => {
    expect(isInternalRead(req({ method: 'POST' }))).toBe(false);
    expect(isInternalRead(req({ headers: { cookie: 'a=b' } }))).toBe(false);
    expect(isInternalRead(req({ headers: { authorization: 'Bearer x' } }))).toBe(false);
    expect(isInternalRead(req({ ip: '203.0.113.9' }))).toBe(false);
    expect(isInternalRead(req({ ip: '172.32.0.1' }))).toBe(false);
  });
});
