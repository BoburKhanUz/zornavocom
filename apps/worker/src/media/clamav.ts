import { createReadStream } from 'node:fs';
import { connect, type Socket } from 'node:net';

export interface ScanResult {
  clean: boolean;
  /** Topilgan imzo nomi (masalan `Eicar-Test-Signature`). */
  signature?: string;
  /** Skaner sozlanmagan (faqat dev/test) — natija "tekshirilmadi". */
  skipped?: boolean;
  /** Natija kontent xeshi keshidan olindi (scan-cache.ts) — fayl shu imzo bazasi versiyasi bilan avval tekshirilgan. */
  cached?: boolean;
}

export interface ScanOptions {
  /** Faylning SHA-256 xeshi (hex). Berilsa, natija keshi ishlatiladi (bir xil fayl qayta skanerlanmaydi). */
  sha256?: string;
}

/** Antivirus skaneri interfeysi (testlarda — test double). */
export interface MalwareScanner {
  scanFile(path: string, opts?: ScanOptions): Promise<ScanResult>;
}

/** clamd manzili: TCP (daemon rejimi, alohida konteyner) yoki unix socket (ondemand rejimi, worker ichida). */
export type ClamdAddress = { host: string; port: number } | { socketPath: string };

const connectTo = (addr: ClamdAddress): Socket =>
  'socketPath' in addr
    ? connect({ path: addr.socketPath })
    : connect({ host: addr.host, port: addr.port });

/**
 * Bitta clamd buyrug'i (`zPING\0`, `zVERSION\0`, `zRELOAD\0`) — javob matni (NUL va bo'shliqlarsiz).
 * Ulanish/vaqt xatosi — reject.
 */
export function clamdCommand(
  addr: ClamdAddress,
  command: 'PING' | 'VERSION' | 'RELOAD',
  timeoutMs: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let reply = '';
    let settled = false;
    const socket = connectTo(addr);
    const done = (err: Error | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve(reply.replace(/\0/g, '').trim());
    };
    socket.setTimeout(timeoutMs, () => done(new Error(`clamd ${command}: vaqt tugadi`)));
    socket.on('error', (e) => done(new Error(`clamd ${command}: ${e.message}`)));
    socket.on('data', (d) => {
      reply += d.toString('utf8');
      if (reply.includes('\0')) done(null);
    });
    socket.on('end', () => done(null));
    socket.on('close', () => done(null));
    socket.on('connect', () => socket.write(`z${command}\0`));
  });
}

/** `ClamAV 1.4.6/27859/Tue Dec 23 07:24:00 2026` → daily imzo bazasi versiyasi (`27859`). */
export function parseClamdVersion(reply: string): number | null {
  const m = /^ClamAV\s+[^/\s]+\/(\d+)\//.exec(reply.trim());
  return m ? Number(m[1]) : null;
}

export const MALWARE_SCANNER = Symbol('MALWARE_SCANNER');

/** Skaner sozlanmagan muhit (dev/test). Productionda env tekshiruvi CLAMAV_HOST ni majburiy qiladi. */
export class DisabledScanner implements MalwareScanner {
  async scanFile(): Promise<ScanResult> {
    return { clean: true, skipped: true };
  }
}

/**
 * clamd INSTREAM protokoli (TCP yoki unix socket): `zINSTREAM\0`, keyin bo'laklar `[uint32 BE uzunlik][ma'lumot]`, oxirida 0.
 * Javob: `stream: OK` yoki `stream: <imzo> FOUND`. Ulanish/vaqt xatosi — vaqtinchalik (vazifa qayta uriniladi),
 * "skip" qilinmaydi (fail closed).
 */
export class ClamdScanner implements MalwareScanner {
  constructor(
    readonly address: ClamdAddress,
    private readonly timeoutMs: number,
  ) {}

  /** Yuklangan imzo bazasi versiyasi (`VERSION`); kesh kaliti uchun. */
  async dbVersion(): Promise<number | null> {
    return parseClamdVersion(
      await clamdCommand(this.address, 'VERSION', Math.min(this.timeoutMs, 10_000)),
    );
  }

  scanFile(path: string): Promise<ScanResult> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let reply = '';
      const socket: Socket = connectTo(this.address);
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
    throw new Error(`clamd: kutilmagan javob: ${text.slice(0, 200) || "(bo'sh)"}`);
  }
}
