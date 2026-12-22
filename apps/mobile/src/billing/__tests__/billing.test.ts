import { extractInviteToken } from '@/billing/api';
import { formatDate, formatMoney } from '@/billing/format';
import en from '@/billing/locales/en';
import ru from '@/billing/locales/ru';
import uzCyrl from '@/billing/locales/uz-Cyrl';
import uzLatn from '@/billing/locales/uz-Latn';

const keys = (o: object, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && v !== null ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
// Ko'plik shakllari (_one/_few/_many/_other) tilga qarab farq qiladi — asosiy kalit bo'yicha solishtiramiz.
const baseKeys = (o: object) => [...new Set(keys(o).map((k) => k.replace(/_(zero|one|two|few|many|other)$/, '')))].sort();

describe('billing (mobil)', () => {
  it.each([
    ['uz-Cyrl', uzCyrl],
    ['ru', ru],
    ['en', en],
  ])('%s: barcha kalitlar mavjud', (_n, loc) => {
    expect(baseKeys(loc)).toEqual(baseKeys(uzLatn));
  });

  it('pul va sana formatlari', () => {
    expect(formatMoney(2_500_000, 'uz-Latn')).toBe('25\u00a0000');
    expect(formatMoney(2_500_050, 'en')).toBe('25,000.50');
    expect(formatDate('2027-01-08T20:00:00.000Z')).toBe('09.01.2027');
  });

  it('taklif tokenini havoladan ajratadi', () => {
    const tok = 'A'.repeat(43);
    expect(extractInviteToken(`https://zornavo.com/premium/invite?token=${tok}`)).toBe(tok);
    expect(extractInviteToken(tok)).toBe(tok);
    expect(extractInviteToken('https://evil.example/?x=1')).toBeNull();
  });
});
