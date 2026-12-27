import { spawn } from 'node:child_process';
import { applyLowPriority } from './process-priority';

export interface ExecResult {
  stdout: Buffer;
  stderr: string;
  code: number;
}

export class ExecError extends Error {
  constructor(
    message: string,
    public readonly code: number | null,
    public readonly stderr: string,
  ) {
    super(message);
    this.name = 'ExecError';
  }
}

/**
 * Tashqi dastur (ffmpeg/ffprobe/fpcalc) — shell'siz (argumentlar massiv, inyeksiya yo'q), vaqt chegarasi bilan,
 * chiqish hajmi cheklangan. stderr oxirgi 64 KB saqlanadi (xato xabari uchun).
 * ffmpeg/ffprobe — `configureLowPriority` sozlagan bo'lsa `ionice`/`nice` ostida (process-priority.ts).
 */
export function run(
  cmd: string,
  args: string[],
  opts: { timeoutMs: number; maxStdoutBytes?: number; input?: Buffer } = { timeoutMs: 600_000 },
): Promise<ExecResult> {
  const maxOut = opts.maxStdoutBytes ?? 64 * 1024 * 1024;
  return new Promise((resolve, reject) => {
    const argv = applyLowPriority(cmd, args);
    const child = spawn(argv.cmd, argv.args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8' },
    });
    const out: Buffer[] = [];
    let outLen = 0;
    let err = '';
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      child.kill('SIGKILL');
    }, opts.timeoutMs);
    child.stdout.on('data', (d: Buffer) => {
      outLen += d.length;
      if (outLen > maxOut) {
        killed = true;
        child.kill('SIGKILL');
        return;
      }
      out.push(d);
    });
    child.stderr.on('data', (d: Buffer) => {
      err += d.toString('utf8');
      if (err.length > 65536) err = err.slice(-65536);
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new ExecError(`${cmd} ishga tushmadi: ${e.message}`, null, ''));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (killed)
        return reject(new ExecError(`${cmd}: vaqt yoki chiqish chegarasi oshdi`, code, err));
      const result = { stdout: Buffer.concat(out), stderr: err, code: code ?? -1 };
      if (code !== 0)
        return reject(
          new ExecError(
            `${cmd} ${code} kodi bilan tugadi: ${err.trim().split('\n').slice(-3).join(' | ')}`,
            code,
            err,
          ),
        );
      resolve(result);
    });
    if (opts.input) child.stdin.end(opts.input);
    else child.stdin.end();
  });
}
