// uz-Latn.json dan uz-Cyrl.json qoralamasini yaratadi (keyin qo'lda tekshiriladi).
// Ishga tushirish: node --experimental-strip-types scripts/translit-messages.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { latinToCyrillic } from '../src/lib/search/translit.ts';

const KEEP = [
  'ZoʻrNavo',
  'Zornavo',
  'Google',
  'Telegram',
  'Email',
  'email',
  'Premium',
  'Lossless',
  'FLAC',
  'EP',
  'SMS',
  'Ctrl',
  'Enter',
  'Esc',
  'E',
  'R',
  'B',
  'kbit',
  'plural',
  'other',
  'terms',
  'privacy',
  'count',
  'kbps',
];
const src = JSON.parse(
  readFileSync(new URL('../src/messages/uz-Latn.json', import.meta.url), 'utf8'),
);
const walk = (v: unknown): unknown => {
  if (typeof v === 'string') {
    // ICU tag nomlari (<terms>…</terms>) va {…} saqlanadi
    return v.replace(
      /(<\/?[a-z]+>)|([^<]+)/g,
      (_m, tag: string | undefined, text: string | undefined) =>
        tag ? tag : latinToCyrillic(text!, KEEP),
    );
  }
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  return v;
};
// Avtomatik o'girish to'g'ri chiqmaydigan joylar uchun qo'lda tekshirilgan qiymatlar
const OVERRIDES: Record<string, string> = {
  'common.tracks': '{count, plural, other {# та қўшиқ}}',
  'search.resultsCount': '{count, plural, other {# та натижа}}',
  'home.premiere': 'Премьера',
  'auth.title': 'Хуш келибсиз!',
};
const out = walk(src) as Record<string, Record<string, unknown>>;
for (const [path, value] of Object.entries(OVERRIDES)) {
  const [ns, key] = path.split('.') as [string, string];
  out[ns]![key] = value;
}
const fixUnits = (v: unknown): unknown =>
  typeof v === 'string'
    ? v.replace(/kbit\/с/g, 'кбит/с')
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fixUnits(x)]))
      : v;
writeFileSync(
  new URL('../src/messages/uz-Cyrl.json', import.meta.url),
  `${JSON.stringify(fixUnits(out), null, 2)}\n`,
);
