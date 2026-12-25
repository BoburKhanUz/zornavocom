import { open, stat } from 'node:fs/promises';
import { join } from 'node:path';

/** ClamAV imzo bazasi (CLAMAV_DB_DIR) holati — fayl sarlavhalaridan, clamd ishga tushirilmasdan o'qiladi. */
export interface ClamavDbInfo {
  /** `daily` bazasi versiyasi — clamd `VERSION` javobidagi raqam bilan bir xil (kesh kaliti shu). */
  version: number;
  /** `daily` bazasi qurilgan vaqt (sarlavhadagi unix vaqt; bo'lmasa fayl mtime). */
  builtAt: Date;
}

/**
 * CVD/CLD sarlavhasi (birinchi 512 bayt): `ClamAV-VDB:<sana>:<versiya>:<imzolar>:<f-level>:<md5>:<dsig>:<builder>:<unix vaqt>`.
 * Noto'g'ri sarlavha — null.
 */
export function parseCvdHeader(header: string): { version: number; builtAt: Date | null } | null {
  const text = header.replace(/\0/g, '').trim();
  if (!text.startsWith('ClamAV-VDB:')) return null;
  const parts = text.split(':');
  const version = Number(parts[2]);
  if (!Number.isInteger(version) || version <= 0) return null;
  const stime = Number(parts[8]);
  return { version, builtAt: Number.isFinite(stime) && stime > 0 ? new Date(stime * 1000) : null };
}

async function readHeader(path: string): Promise<{ version: number; builtAt: Date } | null> {
  let fh;
  try {
    fh = await open(path, 'r');
  } catch {
    return null;
  }
  try {
    const buf = Buffer.alloc(512);
    const { bytesRead } = await fh.read(buf, 0, 512, 0);
    const parsed = parseCvdHeader(buf.subarray(0, bytesRead).toString('latin1'));
    if (!parsed) return null;
    return { version: parsed.version, builtAt: parsed.builtAt ?? (await fh.stat()).mtime };
  } finally {
    await fh.close();
  }
}

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

/**
 * Bazaning joriy holati. `daily.cld` (inkremental yangilangan) va `daily.cvd` dan versiyasi kattasi olinadi —
 * clamd ham shu fayllarni yuklaydi. `daily` yoki `main` bo'lmasa — null (baza hali yuklanmagan).
 */
export async function readClamavDbInfo(dir: string): Promise<ClamavDbInfo | null> {
  const [cld, cvd] = await Promise.all([
    readHeader(join(dir, 'daily.cld')),
    readHeader(join(dir, 'daily.cvd')),
  ]);
  const daily = [cld, cvd]
    .filter((x): x is { version: number; builtAt: Date } => x !== null)
    .sort((a, b) => b.version - a.version)[0];
  if (!daily) return null;
  // `main` bo'lmasa clamd ishga tushmaydi — baza to'liq emas.
  if (!(await exists(join(dir, 'main.cvd'))) && !(await exists(join(dir, 'main.cld')))) return null;
  return { version: daily.version, builtAt: daily.builtAt };
}
