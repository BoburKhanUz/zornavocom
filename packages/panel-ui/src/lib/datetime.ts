/**
 * Panel sana/vaqt maydonlari: brauzer vaqt mintaqasi va lokalidan qat'i nazar platforma vaqti (Asia/Tashkent)
 * va o'zbekcha 24 soatlik `dd.MM.yyyy` / `HH:mm` formati. Studio va admin barcha sana maydonlari shu yerdan.
 */
import { UZ_TIMEZONE } from '@zornavo/shared';

/** Platforma vaqt mintaqasi (sozlamalarda alohida kalit yo'q — `@zornavo/shared` UZ_TIMEZONE). */
export const PLATFORM_TIMEZONE = UZ_TIMEZONE;

const pad = (n: number) => String(n).padStart(2, '0');
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Haqiqiy kalendar sanasimi ("2026-02-30" — yo'q). */
export function isValidIsoDate(v: string): boolean {
  const m = ISO_DATE.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** "2026-12-31" → "31.12.2026" (bo'sh yoki noto'g'ri — ""). */
export function isoDateToDisplay(v: string | null | undefined): string {
  if (!v || !isValidIsoDate(v)) return '';
  const [y, m, d] = v.split('-');
  return `${d}.${m}.${y}`;
}

/** "31.12.2026" (yoki "31122026", "31/12/2026") → "2026-12-31"; noto'g'ri — null, bo'sh — "". */
export function displayToIsoDate(v: string): string | null {
  const s = v.trim();
  if (!s) return '';
  const m =
    /^(\d{1,2})[.\/\-\s](\d{1,2})[.\/\-\s](\d{4})$/.exec(s) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(s);
  if (!m) return null;
  const iso = `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
  return isValidIsoDate(iso) ? iso : null;
}

/** Yozish paytidagi niqob: raqamlar → "dd.MM.yyyy" (nuqtalar avtomatik). */
export function maskDateTyping(v: string): string {
  const digits = v.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`;
}

/** "9:5", "0905", "09:05" → "09:05"; noto'g'ri — null, bo'sh — "". */
export function normalizeTime(v: string): string | null {
  const s = v.trim();
  if (!s) return '';
  const m = /^(\d{1,2})[:.\s]?(\d{2})$/.exec(s) ?? /^(\d{1,2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = m[2] === undefined ? 0 : Number(m[2]);
  return h <= 23 && mi <= 59 ? `${pad(h)}:${pad(mi)}` : null;
}

export function maskTimeTyping(v: string): string {
  const digits = v.replace(/\D/g, '').slice(0, 4);
  return digits.length <= 2 ? digits : `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

/** Vaqt mintaqasining berilgan paytdagi UTC'dan farqi, ms. */
function tzOffsetMs(utcMs: number, timeZone: string): number {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour) % 24,
    Number(p.minute),
    Number(p.second),
  );
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** ISO payt → mintaqadagi sana va vaqt: { date: "2026-12-31", time: "19:00" }. */
export function zonedParts(
  iso: string | null | undefined,
  timeZone: string = PLATFORM_TIMEZONE,
): { date: string; time: string } {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return { date: '', time: '' };
  const t = new Date(ms + tzOffsetMs(ms, timeZone));
  return {
    date: `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`,
    time: `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`,
  };
}

/** Mintaqadagi sana + vaqt → ISO (UTC). Noto'g'ri qiymat — "". */
export function zonedToIso(
  date: string,
  time: string,
  timeZone: string = PLATFORM_TIMEZONE,
): string {
  if (!isValidIsoDate(date)) return '';
  const tm = normalizeTime(time || '00:00');
  if (!tm) return '';
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  const [h, mi] = tm.split(':').map(Number) as [number, number];
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let ms = guess - tzOffsetMs(guess, timeZone);
  // Mintaqa farqi o'zgaradigan (DST) chegaralarda bir marta aniqlashtirish.
  const off2 = tzOffsetMs(ms, timeZone);
  ms = guess - off2;
  return new Date(ms).toISOString();
}

/** Mintaqadagi bugungi sana ("2026-12-31"). */
export function todayIn(timeZone: string = PLATFORM_TIMEZONE, now: number = Date.now()): string {
  return zonedParts(new Date(now).toISOString(), timeZone).date;
}

/** Kalendar sanasiga kun qo'shish ("2026-12-31" + 1 → "2027-01-01"). */
export function addDaysIso(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Kalendar to'ri: oyning haftalari (dushanbadan), har katak "YYYY-MM-DD" yoki null. */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array(lead).fill(null),
    ...Array.from({ length: days }, (_, i) => `${year}-${pad(month)}-${pad(i + 1)}`),
  ];
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Kalendar kunining mintaqadagi boshlanishi (ISO). Filtrlar uchun: "2026-12-24" → 2026-12-23T19:00:00.000Z. */
export function zonedDayStartIso(
  date: string,
  timeZone: string = PLATFORM_TIMEZONE,
): string | undefined {
  return isValidIsoDate(date) ? zonedToIso(date, '00:00', timeZone) : undefined;
}

/** Kalendar kunining mintaqadagi oxiri (23:59:59.999, ISO). */
export function zonedDayEndIso(
  date: string,
  timeZone: string = PLATFORM_TIMEZONE,
): string | undefined {
  if (!isValidIsoDate(date)) return undefined;
  return new Date(Date.parse(zonedToIso(addDaysIso(date, 1), '00:00', timeZone)) - 1).toISOString();
}
