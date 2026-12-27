import type { LoggerService } from '@nestjs/common';
import pino, { type Logger } from 'pino';
import { LOG_REDACT_PATHS } from '../../../api/src/common/security/mask.util';

/**
 * Strukturali loglar (JSON, Loki/Alloy o'qiydi). Shaxsiy ma'lumot (telefon, email, ism, matn, token) logga
 * yozilmaydi: kod faqat ID'larni loglaydi, `redact` esa xato bilan tushib qolishi mumkin bo'lgan maydonlarni yopadi.
 */
export const WORKER_REDACT_PATHS = [
  ...LOG_REDACT_PATHS,
  '*.phone',
  '*.email',
  '*.to',
  '*.displayName',
  '*.body',
  '*.text',
  '*.keyEnc',
  '*.key',
  '*.password',
  '*.authorization',
  '*.Authorization',
];

export function createLogger(level: string): Logger {
  return pino({
    level,
    base: { app: 'zornavo-worker' },
    redact: { paths: WORKER_REDACT_PATHS, censor: '[REDACTED]' },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
  });
}

/** Nest Logger → pino (Nest ichki loglari va API servislaridagi `new Logger(...)` ham JSON bo'ladi). */
export class PinoNestLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}

  private write(
    level: 'info' | 'warn' | 'error' | 'debug' | 'trace' | 'fatal',
    message: unknown,
    params: unknown[],
  ): void {
    const context =
      typeof params[params.length - 1] === 'string' ? (params.pop() as string) : undefined;
    if (message && typeof message === 'object' && !(message instanceof Error)) {
      const msg = typeof params[0] === 'string' ? (params.shift() as string) : undefined;
      this.logger[level]({ context, ...(message as object) }, msg);
      return;
    }
    if (message instanceof Error) {
      this.logger[level]({ context, err: message }, message.message);
      return;
    }
    // Nest error(message, stack, context)
    const stack = level === 'error' && typeof params[0] === 'string' ? params[0] : undefined;
    this.logger[level]({ context, ...(stack ? { stack } : {}) }, String(message));
  }

  log(message: unknown, ...params: unknown[]): void {
    this.write('info', message, params);
  }
  error(message: unknown, ...params: unknown[]): void {
    this.write('error', message, params);
  }
  warn(message: unknown, ...params: unknown[]): void {
    this.write('warn', message, params);
  }
  debug(message: unknown, ...params: unknown[]): void {
    this.write('debug', message, params);
  }
  verbose(message: unknown, ...params: unknown[]): void {
    this.write('trace', message, params);
  }
  fatal(message: unknown, ...params: unknown[]): void {
    this.write('fatal', message, params);
  }
}

export const LOGGER = Symbol('LOGGER');
