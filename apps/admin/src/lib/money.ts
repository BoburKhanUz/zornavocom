/**
 * So'm summasi (foydalanuvchi kiritgan matn) → tiyin (minor) satri. Bo'shliqlar va ming ajratuvchilar
 * (bo'shliq, NBSP, `_`) e'tiborga olinmaydi; kasr ajratuvchi `.` yoki `,` (ko'pi bilan 2 xona).
 * Noto'g'ri yoki manfiy qiymat — `null`. BigInt bilan: katta summalarda aniqlik yo'qolmaydi.
 */
export function uzsToMinor(input: string): string | null {
  const s = input.replace(/[\s\u00a0_]/g, '').replace(',', '.');
  const m = /^(\d{1,16})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  return (BigInt(m[1]!) * 100n + BigInt((m[2] ?? '').padEnd(2, '0') || '0')).toString();
}
