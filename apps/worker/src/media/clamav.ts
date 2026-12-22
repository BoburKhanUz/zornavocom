import { createReadStream } from 'node:fs';
import { connect, type Socket } from 'node:net';

export interface ScanResult {
  clean: boolean;
  /** Topilgan imzo nomi (masalan `Eicar-Test-Signature`). */
  signature?: string;
  /** Skaner sozlanmagan (faqat dev/test) — natija "tekshirilmadi". */
  skipped?: boolean;
}

/** Antivirus skaneri interfeysi (testlarda — test double). */
export interface MalwareScanner {
  scanFile(path: string): Promise<ScanResult>;
}
export const MALWARE_SCANNER = Symbol('MALWARE_SCANNER');

/** Skaner sozlanmagan muhit (dev/test). Productionda env tekshiruvi CLAMAV_HOST ni majburiy qiladi. */
export class DisabledScanner implements MalwareScanner {
  async scanFile(): Promise<ScanResult> {
    return { clean: true, skipped: true };
  }
}

/**
 * clamd INSTREAM protokoli (TCP): `zINSTREAM\0`, keyin bo'laklar `[uint32 BE uzunlik][ma'lumot]`, oxirida 0.
 * Javob: `stream: OK` yoki `stream: <imzo> FOUND`. Ulanish/vaqt xatosi — vaqtinchalik (vazifa qayta uriniladi),
 * "skip" qilinmaydi (fail closed).
 */
export class ClamdScanner implements MalwareScanner {
  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly timeoutMs: number,
  ) {}

  scanFile(path: string): Promise<ScanResult> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let reply = '';
      const socket: Socket = connect({ host: this.host, port: this.port });
      const done = (err: Error | null, res?: ScanResult) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (err) reject(err);
        else resolve(res!);
      };
      socket.setTimeout(this.timeoutMs, () => done(new Error('clamd: vaqt tugadi')));
      socket.on('error', (e) => done(new Error(`clamd: ${e.message}`)));
      socket.on('data', (d) => {
        reply += d.toString('utf8');
      });
      socket.on('end', () => done(null, ClamdScanner.parseReply(reply)));
      socket.on('close', () => {
        if (!settled) {
          try {
            done(null, ClamdScanner.parseReply(reply));
          } catch (e) {
            done(e as Error);
          }
        }
      });
      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        const stream = createReadStream(path, { highWaterMark: 64 * 1024 });
        stream.on('data', (chunk) => {
          const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
          const len = Buffer.alloc(4);
          len.writeUInt32BE(buf.length, 0);
          if (!socket.write(Buffer.concat([len, buf]))) {
            stream.pause();
            socket.once('drain', () => stream.resume());
          }
        });
        stream.on('error', (e) => done(e));
        stream.on('end', () => socket.write(Buffer.from([0, 0, 0, 0])));
      });
    });
  }

  static parseReply(reply: string): ScanResult {
    const text = reply.replace(/\0/g, '').trim();
    if (/:\s*OK$/.test(text)) return { clean: true };
    const m = /:\s*(.+)\s+FOUND$/.exec(text);
    if (m) return { clean: false, signature: m[1].trim().slice(0, 200) };
    // INSTREAM size limit exceeded, ERROR ... — skanerlanmadi: vaqtinchalik xato sifatida qaytariladi.
    throw new Error(`clamd: kutilmagan javob: ${text.slice(0, 200) || '(bo\'sh)'}`);
  }
}
