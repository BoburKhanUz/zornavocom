import { createWriteStream } from 'node:fs';
import { ZipFile } from 'yazl';
import { csvCell } from '../maintenance/partitions';

/**
 * Eksportga hech qachon tushmaydigan maydonlar (xeshlar, tokenlar, sirlar, provayder xom javoblari).
 * Deny-list ikkinchi himoya: bo'limlar baribir `select`/`omit` bilan tanlanadi.
 */
const SECRET_FIELD =
  /(hash|secret|token|password|cipher|keyenc|rawpayload|recovery|otpcode|eimzosignature)/i;

/** BigInt/Decimal/Date → JSON-mos qiymatlar, maxfiy maydonlar olib tashlanadi. */
export function sanitize(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return undefined;
  if (Array.isArray(value)) return value.map(sanitize);
  if (typeof value === 'object') {
    if (
      typeof (value as { toFixed?: unknown }).toFixed === 'function' &&
      typeof (value as { toString: () => string }).toString === 'function' &&
      'd' in (value as object)
    ) {
      return (value as { toString: () => string }).toString(); // Prisma.Decimal
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_FIELD.test(k)) continue;
      const s = sanitize(v);
      if (s !== undefined) out[k] = s;
    }
    return out;
  }
  return value;
}

/** Qatorlar → CSV (ustunlar barcha qatorlar kalitlari birlashmasi; ichki obyektlar JSON). */
export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols: string[] = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  const lines = [cols.map(csvCell).join(',')];
  for (const r of rows) lines.push(cols.map((c) => csvCell(r[c])).join(','));
  // Excel UTF-8 ni to'g'ri ochishi uchun BOM.
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** Fayllarni zip arxivga yozish. */
export async function writeZip(
  path: string,
  files: { name: string; content: string | Buffer }[],
): Promise<void> {
  const zip = new ZipFile();
  const out = createWriteStream(path);
  const done = new Promise<void>((res, rej) => {
    out.on('close', () => res());
    out.on('error', rej);
    zip.outputStream.on('error', rej);
  });
  zip.outputStream.pipe(out);
  const mtime = new Date();
  for (const f of files)
    zip.addBuffer(Buffer.isBuffer(f.content) ? f.content : Buffer.from(f.content, 'utf8'), f.name, {
      mtime,
      mode: 0o100644,
    });
  zip.end();
  await done;
}

/** Arxivdagi README (4 tilda). */
export const EXPORT_README = [
  "ZoʻrNavo — shaxsiy ma'lumotlar eksporti / Шахсий маълумотлар экспорти / Экспорт персональных данных / Personal data export",
  '',
  "data.json — barcha bo'limlar (JSON). *.csv — har bir bo'lim jadval ko'rinishida.",
  'data.json — барча бўлимлар (JSON). *.csv — ҳар бир бўлим жадвал кўринишида.',
  'data.json — все разделы (JSON). *.csv — каждый раздел в виде таблицы.',
  'data.json — all sections (JSON). *.csv — each section as a table.',
  '',
].join('\n');
