import { Errors } from '../common/errors/app-exception';

/**
 * Kursor (keyset) sahifalash: `{ t: ISO vaqt, id }` → base64url. Offset ishlatilmaydi — katta ro'yxatlarda ham
 * barqaror va tez (indeks `(user_id, created_at DESC)`).
 */
export interface Cursor {
  t: string;
  id: string;
}

export function encodeCursor(t: Date, id: string): string {
  return Buffer.from(JSON.stringify({ t: t.toISOString(), id }), 'utf8').toString('base64url');
}

export function decodeCursor(raw: string | undefined): { t: Date; id: string } | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<Cursor>;
    const t = new Date(String(v.t));
    if (!Number.isFinite(t.getTime()) || typeof v.id !== 'string' || v.id.length > 64)
      throw new Error('bad');
    return { t, id: v.id };
  } catch {
    throw Errors.badRequest('INVALID_CURSOR', "Kursor noto'g'ri");
  }
}

/** `take: limit + 1` natijasidan sahifa va keyingi kursor. */
export function pageOf<T>(
  rows: T[],
  limit: number,
  key: (row: T) => { t: Date; id: string },
): { rows: T[]; nextCursor: string | null } {
  const has = rows.length > limit;
  const page = has ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];
  return { rows: page, nextCursor: has && last ? encodeCursor(key(last).t, key(last).id) : null };
}
