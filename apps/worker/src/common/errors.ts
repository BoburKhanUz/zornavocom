import { UnrecoverableError } from 'bullmq';

/**
 * Qayta urinish ma'nosiz bo'lgan xato (noto'g'ri fayl, payload, topilmagan obyekt): vazifa darhol
 * muvaffaqiyatsiz bo'ladi va dead-letter navbatiga o'tadi. Vaqtinchalik xatolar (tarmoq, DB) oddiy `Error` —
 * backoff bilan qayta uriniladi.
 */
export class PermanentJobError extends UnrecoverableError {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = 'PermanentJobError';
  }
}

/** Xato xabarini qisqartirish (DB/log uchun; stack va katta chiqishlar kesiladi). */
export function errorMessage(err: unknown, max = 1000): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.length > max ? `${msg.slice(0, max)}…` : msg;
}
