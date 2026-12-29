/**
 * Tarjima lug'atlarini tekshirish (har bir ilova testlarida ishlatiladi):
 *  - har bir til uz-Latn bilan aynan bir xil kalitlar to'plamiga ega;
 *  - bo'sh qiymatlar yo'q;
 *  - placeholder/ICU parametrlari barcha tillarda bir xil ({name}, {count, plural, …}, i18next {{name}});
 *  - uz-Cyrl qiymatlarida lotin yozuvidagi o'zbekcha so'zlar qolmagan (brend/texnik so'zlardan tashqari).
 */
import { TRANSLIT_PROTECTED } from './translit';

export type MessageTree = { readonly [key: string]: string | MessageTree | readonly unknown[] };

/** Ichma-ich lug'atni `a.b.c → qiymat` ko'rinishiga keltiradi (massivlar indeks bilan). */
export function flattenMessages(tree: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (typeof tree === 'string') {
    out[prefix] = tree;
  } else if (Array.isArray(tree)) {
    tree.forEach((v, i) => flattenMessages(v, prefix ? `${prefix}.${i}` : String(i), out));
  } else if (tree && typeof tree === 'object') {
    for (const [k, v] of Object.entries(tree)) flattenMessages(v, prefix ? `${prefix}.${k}` : k, out);
  } else if (tree !== undefined && tree !== null) {
    out[prefix] = String(tree);
  }
  return out;
}

/**
 * Matndagi parametr nomlari (tartiblangan, takrorsiz): `{name}`, `{count, plural, …}` (ICU — faqat parametr nomi,
 * variantlar ichidagi matn emas), `{{name}}` (i18next), `<b>…</b>` teglari (`<b>`).
 */
export function extractParams(s: string): string[] {
  const out = new Set<string>();
  for (const m of s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)) out.add(m[1]);
  const plain = s.replace(/\{\{\s*\w+\s*\}\}/g, '');
  // ICU: { nomi } yoki { nomi, turi, ... } — faqat birinchi darajadagi va variantlar ichidagi parametrlar
  for (const m of plain.matchAll(/\{\s*(\w+)\s*(?:,\s*(\w+)\s*)?[,}]/g)) {
    // `one {trek}` / `other {…}` — variant bloki matni, parametr emas
    if (/(?:zero|one|two|few|many|other|=\d+)\s*$/.test(plain.slice(0, m.index))) continue;
    out.add(m[1]);
  }
  for (const m of plain.matchAll(/<(\w+)>/g)) out.add(`<${m[1]}>`);
  return [...out].sort();
}

export interface CatalogIssue {
  locale: string;
  key: string;
  problem: 'missing' | 'extra' | 'empty' | 'params' | 'latin';
  detail?: string;
}

export interface CompareOptions {
  /** uz-Cyrl lotin harflarini tekshirish uchun qo'shimcha ruxsat etilgan so'zlar. */
  allowLatin?: readonly string[];
  /** Bu kalitlar uchun parametr tekshiruvi o'tkazilmaydi (masalan, tarjimada sonni so'z bilan yozish). */
  skipParams?: readonly string[];
  /** Bu kalitlar bo'sh bo'lishi mumkin. */
  allowEmpty?: readonly string[];
  /** uz-Cyrl lotin tekshiruvidan o'tkazilmaydigan kalitlar (masalan, qo'lda ko'rib chiqilgan tuzatishlar). */
  skipLatin?: readonly string[];
  /**
   * i18next ko'plik kalitlari (`count_one`, `count_few`, `count_other`): tillar orasida variantlar soni farq qiladi,
   * shuning uchun asosiy nom (`count`) bo'yicha solishtiriladi (parametrlar — barcha variantlar birlashmasi).
   */
  i18nextPlurals?: boolean;
}

const DEFAULT_LATIN_ALLOW = [
  'ZoʻrNavo', 'Zornavo', 'Studio', 'Admin', 'Premium', 'Wrapped', 'Lossless', 'Family', 'Duo', 'Student', 'Individual',
  'Sign', 'in', 'with', 'Play', 'App', 'Store', 'Hi-Fi', 'Hi', 'Fi', 'plural', 'select', 'selectordinal', 'zero', 'one', 'two', 'few', 'many', 'other',
];

/** uz-Cyrl qiymatida qolgan lotin so'zlari (placeholder, teg, URL, email, brend va qisqartmalardan tashqari). */
export function latinLeftovers(value: string, allow: readonly string[] = []): string[] {
  const allowed = new Set([...DEFAULT_LATIN_ALLOW, ...allow].map((w) => w.toLowerCase()));
  const stripped = value
    .replace(/\{\{\s*\w+\s*\}\}/g, ' ')
    .replace(/\{\s*\w+\s*(?:,\s*\w+\s*,?)?/g, ' ')
    .replace(/<\/?\w+\s*\/?>/g, ' ')
    .replace(/\[[^\]\n]{1,40}\]/g, ' ')
    .replace(/\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+(?:=\S+)?/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, ' ');
  const words = stripped.match(/[A-Za-z][A-Za-z'’ʻ-]*/g) ?? [];
  return words.filter((w) => {
    const bare = w.replace(/['’ʻ-]+$/, '');
    if (bare.length > 1 && bare === bare.toUpperCase()) return false; // ISRC, SMS, 2FA
    if (bare.length === 1) return false; // E (explicit), x (×)
    const l = bare.toLowerCase();
    return !allowed.has(l) && !TRANSLIT_PROTECTED.has(l);
  });
}

/**
 * Asosiy (uz-Latn) lug'at bilan boshqa tillarni solishtiradi. `locales` — { 'uz-Cyrl': …, ru: …, en: … }.
 * Asosiy lug'atning o'zi ham bo'sh qiymatlarga tekshiriladi.
 */
const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;

function collapsePlurals(m: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(m)) {
    const base = k.replace(PLURAL_SUFFIX, '');
    out[base] = base in out ? `${out[base]} | ${v}` : v;
  }
  return out;
}

export function compareCatalogs(base: unknown, locales: Record<string, unknown>, opts: CompareOptions = {}): CatalogIssue[] {
  const issues: CatalogIssue[] = [];
  const flat = (t: unknown) => (opts.i18nextPlurals ? collapsePlurals(flattenMessages(t)) : flattenMessages(t));
  const b = flat(base);
  const allowEmpty = new Set(opts.allowEmpty ?? []);
  const skipParams = new Set(opts.skipParams ?? []);
  const skipLatin = new Set(opts.skipLatin ?? []);
  for (const [k, v] of Object.entries(b)) if (!v.trim() && !allowEmpty.has(k)) issues.push({ locale: 'uz-Latn', key: k, problem: 'empty' });
  for (const [locale, tree] of Object.entries(locales)) {
    const m = flat(tree);
    for (const k of Object.keys(b)) {
      if (!(k in m)) {
        issues.push({ locale, key: k, problem: 'missing' });
        continue;
      }
      const v = m[k];
      if (!v.trim()) {
        if (!allowEmpty.has(k)) issues.push({ locale, key: k, problem: 'empty' });
        continue;
      }
      if (!skipParams.has(k)) {
        const pb = extractParams(b[k]).join(' ');
        const pl = extractParams(v).join(' ');
        if (pb !== pl) issues.push({ locale, key: k, problem: 'params', detail: `uz-Latn: [${pb}] ≠ ${locale}: [${pl}]` });
      }
      if (locale === 'uz-Cyrl' && !skipLatin.has(k)) {
        const left = latinLeftovers(v, opts.allowLatin);
        if (left.length) issues.push({ locale, key: k, problem: 'latin', detail: left.join(', ') });
      }
    }
    for (const k of Object.keys(m)) if (!(k in b)) issues.push({ locale, key: k, problem: 'extra' });
  }
  return issues;
}

export function formatCatalogIssues(issues: CatalogIssue[]): string {
  return issues.map((i) => `${i.locale} ${i.problem}: ${i.key}${i.detail ? ` — ${i.detail}` : ''}`).join('\n');
}

export interface GeneratedModuleOptions {
  /** Eksport nomi, masalan `uzCyrl`. */
  exportName: string;
  /** Tip annotatsiyasi, masalan `DeepStrings<StudioMessages>`. */
  type: string;
  /** Import qatorlari (tip uchun). */
  imports?: string[];
  /** Manba va qayta generatsiya buyrug'i (sarlavha izohida). */
  source: string;
  command: string;
  value: unknown;
}

/** Generatsiya qilingan lug'at moduli matni (deterministik: kalitlar tartibi manbadagidek). */
export function renderGeneratedModule(o: GeneratedModuleOptions): string {
  const head = [
    '// AUTO-GENERATED — qo‘lda tahrirlamang.',
    `// Manba: ${o.source} (uz-Latn → uz-Cyrl transliteratsiya + qo‘lda tuzatishlar).`,
    `// Yangilash: ${o.command}`,
    ...(o.imports ?? []),
    '',
  ].join('\n');
  return `${head}\nexport const ${o.exportName}: ${o.type} = ${JSON.stringify(o.value, null, 2)};\n`;
}
