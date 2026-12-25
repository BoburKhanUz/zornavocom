import { connect as netConnect, type Socket } from 'node:net';
import { connect as tlsConnect, type TLSSocket } from 'node:tls';

export interface SmtpProbeInput {
  host: string;
  port: number;
  user: string;
  password: string;
  timeoutMs: number;
  /** Faqat testlar uchun false: shifrlanmagan ulanishda parol yuborishga ruxsat. Productionda doim true. */
  requireTls?: boolean;
}

export type SmtpProbeResult =
  | { code: 'OK' }
  | {
      code: 'AUTH_FAILED' | 'UPSTREAM_ERROR' | 'INVALID_CONFIG' | 'TIMEOUT' | 'NETWORK_ERROR';
      detail?: string;
    };

export type SmtpProbe = (input: SmtpProbeInput) => Promise<SmtpProbeResult>;

/**
 * SMTP ulanishini tekshirish (xat yubormaydi): ulanish → EHLO → STARTTLS (465-portda darhol TLS) → AUTH PLAIN → QUIT.
 * TLS'siz serverga parol hech qachon yuborilmaydi. Server javoblari faqat status kodi sifatida qaytadi.
 */
export const smtpProbe: SmtpProbe = async (input) => {
  const requireTls = input.requireTls ?? true;
  let socket: Socket | TLSSocket | undefined;
  const timer = setTimeout(() => socket?.destroy(new ProbeTimeout()), input.timeoutMs);
  try {
    const implicitTls = input.port === 465;
    socket = implicitTls
      ? tlsConnect({ host: input.host, port: input.port, servername: input.host })
      : netConnect({ host: input.host, port: input.port });
    let reader = new LineReader(socket);
    await reader.waitConnect(implicitTls ? 'secureConnect' : 'connect');
    expect(await reader.response(), 220);
    let ehlo = await reader.command('EHLO zornavo.local');
    expect(ehlo, 250);
    let secure = implicitTls;
    if (!secure && /\bSTARTTLS\b/i.test(ehlo.text)) {
      expect(await reader.command('STARTTLS'), 220);
      reader.detach();
      const plain = socket;
      socket = tlsConnect({ socket: plain, servername: input.host });
      reader = new LineReader(socket);
      await reader.waitConnect('secureConnect');
      ehlo = await reader.command('EHLO zornavo.local');
      expect(ehlo, 250);
      secure = true;
    }
    if (!secure && requireTls) return { code: 'INVALID_CONFIG', detail: 'STARTTLS unsupported' };
    const token = Buffer.from(`\u0000${input.user}\u0000${input.password}`, 'utf8').toString(
      'base64',
    );
    const auth = await reader.command(`AUTH PLAIN ${token}`);
    await reader.command('QUIT').catch(() => undefined);
    if (auth.code === 235) return { code: 'OK' };
    if (auth.code === 535 || auth.code === 534 || auth.code === 530)
      return { code: 'AUTH_FAILED', detail: `SMTP ${auth.code}` };
    return { code: 'UPSTREAM_ERROR', detail: `SMTP ${auth.code}` };
  } catch (err) {
    if (err instanceof ProbeTimeout) return { code: 'TIMEOUT' };
    if (err instanceof UnexpectedReply)
      return { code: 'UPSTREAM_ERROR', detail: `SMTP ${err.replyCode}` };
    return { code: 'NETWORK_ERROR' };
  } finally {
    clearTimeout(timer);
    socket?.destroy();
  }
};

class ProbeTimeout extends Error {}
class UnexpectedReply extends Error {
  constructor(readonly replyCode: number) {
    super(`SMTP ${replyCode}`);
  }
}

function expect(r: { code: number }, code: number) {
  if (r.code !== code) throw new UnexpectedReply(r.code);
}

/** SMTP javoblarini qatorlab o'qish (ko'p qatorli `250-...` / yakuniy `250 ...`). */
class LineReader {
  private buf = '';
  private lines: string[] = [];
  private waiters: Array<() => void> = [];
  private error?: Error;
  private readonly onData = (chunk: Buffer) => {
    this.buf += chunk.toString('utf8');
    let idx: number;
    while ((idx = this.buf.indexOf('\n')) >= 0) {
      this.lines.push(this.buf.slice(0, idx).replace(/\r$/, ''));
      this.buf = this.buf.slice(idx + 1);
    }
    this.wake();
  };
  private readonly onError = (err: Error) => {
    this.error = err;
    this.wake();
  };
  private readonly onClose = () => {
    this.error ??= new Error('closed');
    this.wake();
  };

  constructor(private readonly socket: Socket | TLSSocket) {
    socket.on('data', this.onData);
    socket.on('error', this.onError);
    socket.on('close', this.onClose);
  }

  detach() {
    this.socket.off('data', this.onData);
    this.socket.off('error', this.onError);
    this.socket.off('close', this.onClose);
  }

  waitConnect(event: 'connect' | 'secureConnect'): Promise<void> {
    return new Promise((resolve, reject) => {
      this.socket.once(event, () => resolve());
      this.socket.once('error', reject);
    });
  }

  async command(line: string) {
    this.socket.write(`${line}\r\n`);
    return this.response();
  }

  async response(): Promise<{ code: number; text: string }> {
    const collected: string[] = [];
    for (;;) {
      while (this.lines.length) {
        const l = this.lines.shift()!;
        collected.push(l);
        if (/^\d{3} /.test(l) || /^\d{3}$/.test(l))
          return { code: Number(l.slice(0, 3)), text: collected.join('\n') };
      }
      if (this.error) throw this.error;
      await new Promise<void>((r) => this.waiters.push(r));
    }
  }

  private wake() {
    const w = this.waiters;
    this.waiters = [];
    w.forEach((f) => f());
  }
}
