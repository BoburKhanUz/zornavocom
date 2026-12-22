import { SetMetadata } from '@nestjs/common';

export const AUDIT_KEY = 'zv:audit';

export interface AuditOptions {
  action: string;
  entityType?: string;
  /** Marshrut parametri nomi (masalan 'id' yoki 'key'), entityId shundan olinadi. */
  entityIdParam?: string;
}

/** Muvaffaqiyatli bajarilgan admin harakatini audit jurnaliga yozadi (AuditInterceptor). */
export const Audit = (action: string, opts: Omit<AuditOptions, 'action'> = {}) =>
  SetMetadata(AUDIT_KEY, { action, ...opts } satisfies AuditOptions);
