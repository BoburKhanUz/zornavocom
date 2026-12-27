import { createServer, type Server, type Socket } from 'node:net';
import { smtpProbe } from './smtp-probe';

/** Minimal soxta SMTP server (TLS'siz) — faqat protokol oqimini tekshirish uchun. */
function fakeSmtp(opts: { authCode: number; starttls?: boolean; silent?: boolean }) {
  const seen: string[] = [];
  const server: Server = createServer((sock: Socket) => {
    if (opts.silent) return;
    sock.write('220 fake ESMTP\r\n');
    let buf = '';
    sock.on('data', (d) => {
      buf += d.toString();
      let i: number;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        seen.push(line);
        if (line.startsWith('EHLO'))
          sock.write(`250-fake\r\n${opts.starttls ? '250-STARTTLS\r\n' : ''}250 AUTH PLAIN\r\n`);
        else if (line.startsWith('AUTH PLAIN')) sock.write(`${opts.authCode} result\r\n`);
        else if (line === 'QUIT') sock.end('221 bye\r\n');
      }
    });
  });
  return new Promise<{ port: number; seen: string[]; close: () => Promise<void> }>((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port;
      resolve({ port, seen, close: () => new Promise((r) => server.close(() => r())) });
    }),
  );
}

describe('smtpProbe', () => {
  it('AUTH 235 → OK (faqat testda TLS talab qilinmaydi)', async () => {
    const s = await fakeSmtp({ authCode: 235 });
    const r = await smtpProbe({
      host: '127.0.0.1',
      port: s.port,
      user: 'u',
      password: 'p',
      timeoutMs: 3000,
      requireTls: false,
    });
    expect(r).toEqual({ code: 'OK' });
    expect(s.seen[0]).toMatch(/^EHLO/);
    await s.close();
  });

  it('AUTH 535 → AUTH_FAILED', async () => {
    const s = await fakeSmtp({ authCode: 535 });
    const r = await smtpProbe({
      host: '127.0.0.1',
      port: s.port,
      user: 'u',
      password: 'p',
      timeoutMs: 3000,
      requireTls: false,
    });
    expect(r.code).toBe('AUTH_FAILED');
    await s.close();
  });

  it("STARTTLS yo'q server — parol yuborilmaydi (INVALID_CONFIG)", async () => {
    const s = await fakeSmtp({ authCode: 235 });
    const r = await smtpProbe({
      host: '127.0.0.1',
      port: s.port,
      user: 'u',
      password: 'p',
      timeoutMs: 3000,
    });
    expect(r.code).toBe('INVALID_CONFIG');
    expect(s.seen.some((l) => l.startsWith('AUTH'))).toBe(false);
    await s.close();
  });

  it('javob bermaydigan server → TIMEOUT', async () => {
    const s = await fakeSmtp({ authCode: 235, silent: true });
    const r = await smtpProbe({
      host: '127.0.0.1',
      port: s.port,
      user: 'u',
      password: 'p',
      timeoutMs: 300,
    });
    expect(r.code).toBe('TIMEOUT');
    await s.close();
  });

  it("ulanib bo'lmaydi → NETWORK_ERROR", async () => {
    const s = await fakeSmtp({ authCode: 235 });
    await s.close();
    const r = await smtpProbe({
      host: '127.0.0.1',
      port: s.port,
      user: 'u',
      password: 'p',
      timeoutMs: 2000,
    });
    expect(r.code).toBe('NETWORK_ERROR');
  });
});
