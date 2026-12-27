import { accessSync, constants } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

/**
 * FFmpeg/ffprobe past ustuvorlikda (umumiy server: boshqa loyiha va API CPU/diskni yo'qotmasin).
 * `nice -n N` — CPU, `ionice -c3 -t` — disk "idle" sinfi (faqat bo'sh disk vaqtida; `-t` — o'rnatib bo'lmasa ham
 * dastur ishlaydi). Ikkalasi ham `exec` qiladi — PID o'zgarmaydi, vaqt chegarasidagi SIGKILL asl jarayonga tegadi.
 * Root/CAP talab qilinmaydi (niceness faqat oshiriladi, idle sinf oddiy foydalanuvchiga ruxsat).
 */
export interface LowPriorityConfig {
  /** Shu dasturlar past ustuvorlikda (FFMPEG_PATH, FFPROBE_PATH). */
  commands: string[];
  /** 0 — o'chiq. */
  nice: number;
  ioniceIdle: boolean;
  /** Topilgan dastur yo'li (null — yo'q). */
  nicePath: string | null;
  ionicePath: string | null;
}

let active: LowPriorityConfig | null = null;

/** PATH'dan bajariladigan faylni topish (bir marta, ishga tushishda). */
export function findExecutable(
  name: string,
  pathEnv = process.env.PATH ?? '/usr/bin:/bin',
): string | null {
  const candidates = isAbsolute(name)
    ? [name]
    : pathEnv
        .split(delimiter)
        .filter(Boolean)
        .map((d) => join(d, name));
  for (const c of candidates) {
    try {
      accessSync(c, constants.X_OK);
      return c;
    } catch {
      /* keyingisi */
    }
  }
  return null;
}

/** argv: `[ionice -c3 -t] [nice -n N] cmd ...args`. Sof funksiya (testlanadi). */
export function buildLowPriorityArgv(
  cmd: string,
  args: string[],
  cfg: LowPriorityConfig | null,
): { cmd: string; args: string[] } {
  if (!cfg || !cfg.commands.includes(cmd)) return { cmd, args };
  const prefix: string[] = [];
  if (cfg.ioniceIdle && cfg.ionicePath) prefix.push(cfg.ionicePath, '-c3', '-t');
  if (cfg.nice > 0 && cfg.nicePath) prefix.push(cfg.nicePath, '-n', String(cfg.nice));
  if (!prefix.length) return { cmd, args };
  return { cmd: prefix[0], args: [...prefix.slice(1), cmd, ...args] };
}

/**
 * Ishga tushishda bir marta chaqiriladi: `nice`/`ionice` mavjudligi tekshiriladi, yo'q bo'lsa jimgina o'tkaziladi.
 * Qaytaradi — amaldagi holat (log uchun).
 */
export function configureLowPriority(
  opts: { commands: string[]; nice: number; ioniceIdle: boolean },
  find: (n: string) => string | null = findExecutable,
): LowPriorityConfig {
  const cfg: LowPriorityConfig = {
    commands: opts.commands.filter(Boolean),
    nice: opts.nice,
    ioniceIdle: opts.ioniceIdle,
    nicePath: opts.nice > 0 ? find('nice') : null,
    ionicePath: opts.ioniceIdle ? find('ionice') : null,
  };
  active = cfg;
  return cfg;
}

/** `run()` ichida ishlatiladi. */
export function applyLowPriority(cmd: string, args: string[]): { cmd: string; args: string[] } {
  return buildLowPriorityArgv(cmd, args, active);
}

/** Testlar uchun. */
export function resetLowPriority(): void {
  active = null;
}
