/**
 * Oʻzbek (lotin) matnlaridagi apostroflar: brend qoidasi boʻyicha
 *  - oʻ / gʻ harflari — U+02BB (ʻ, "turned comma"),
 *  - tutuq belgisi (sanʼat, aʼzo, Studioʼga) — U+02BC (ʼ, "modifier apostrophe").
 * ASCII ' (va ` ‘ ’) soʻz ichida ishlatilmaydi: kirillga transliteratsiyada,
 * qidiruvda va ICU formatlashda (' — ICU escape belgisi) muammo tugʻdiradi.
 *
 * Bu modul uz-Latn lugʻatlarini tekshiradi (CI testi) va avtomatik tuzatadi.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

export const OKINA = 'ʻ'; // U+02BB
export const TUTUQ = 'ʼ'; // U+02BC

/**
 * Soʻz ichidagi notoʻgʻri apostrof: harf + ['`‘’] + harf, yoki soʻz oxiridagi gʻ ("togʻ", "bogʻ")
 * — agar soʻz oʻzi tirnoq bilan ochilmagan boʻlsa ('blog' — iqtibos).
 */
const WRONG_IN_WORD =
  /(\p{L})(['`‘’])(?=\p{L})|(?<!['`‘’][\p{L}ʻʼ]*)(?<=[\p{L}ʻʼ])([gG])(['`‘’])(?![\p{L}\d])/gu;

/**
 * -o/-g bilan tugaydigan chet soʻzlar (qoʻshimcha tutuq bilan qoʻshiladi: "Studioʼga").
 * Bu yerda oʻ/gʻ emas, tutuq kerak.
 */
const O_G_FOREIGN_STEMS = [
  'studio',
  'radio',
  'video',
  'audio',
  'demo',
  'promo',
  'logo',
  'foto',
  'photo',
  'stereo',
  'info',
  'euro',
  'navo',
  'zoʻrnavo',
  'zornavo',
  'blog',
  'tag',
  'log',
  'hashtag',
  'disco',
  'kilo',
  'turbo',
  'expo',
  'uzcard',
  'mono',
];

function wordBefore(text: string, idx: number): string {
  let s = idx;
  while (s > 0 && /[\p{L}ʻʼ]/u.test(text[s - 1]!)) s--;
  return text.slice(s, idx + 1);
}

/**
 * Brend qoʻshimchasi — loyiha kelishuvi boʻyicha ’ (U+2019): "ZoʻrNavo’ning", "ZoʻrNavo’da"
 * (mobil `localeEncoding.test.ts`, web `messages.test.ts` ham shuni talab qiladi).
 */
export const BRAND_SUFFIX_MARK = '’';
const BRAND_SUFFIX_ANY = /ZoʻrNavo['`‘’ʼ](?=\p{L})/gu;
const BRAND_SUFFIX_WRONG = /ZoʻrNavo['`‘ʼ](?=\p{L})/u;
const BRAND_PLACEHOLDER = '\u0000';

/** ASCII/tipografik apostroflarni ʻ/ʼ ga almashtiradi (faqat soʻz ichida); brend qoʻshimchasi — ’. */
export function normalizeUzApostrophes(text: string): string {
  return normalizeWords(text.replace(BRAND_SUFFIX_ANY, `ZoʻrNavo${BRAND_PLACEHOLDER}`)).replaceAll(
    BRAND_PLACEHOLDER,
    BRAND_SUFFIX_MARK,
  );
}

function normalizeWords(text: string): string {
  return text.replace(WRONG_IN_WORD, (...args: unknown[]) => {
    const letter = (args[1] ?? args[3]) as string;
    const offset = args[5] as number;
    const whole = args[6] as string;
    if (args[3] !== undefined) return letter + OKINA; // soʻz oxiridagi gʻ
    const lower = letter.toLowerCase();
    if (lower === 'o' || lower === 'g') {
      const word = wordBefore(whole, offset).toLowerCase();
      // "Studio'ga", "blog'ga" — chet soʻz + qoʻshimcha → tutuq
      const isForeign =
        word.length > 1 &&
        O_G_FOREIGN_STEMS.some(
          (s) =>
            word.endsWith(s) &&
            word.length >= s.length &&
            (word.length === s.length || !/\p{L}/u.test(word[word.length - s.length - 1] ?? '')),
        );
      return letter + (isForeign ? TUTUQ : OKINA);
    }
    return letter + TUTUQ;
  });
}

export function hasWrongUzApostrophe(text: string): boolean {
  if (BRAND_SUFFIX_WRONG.test(text)) return true;
  WRONG_IN_WORD.lastIndex = 0;
  const r = WRONG_IN_WORD.test(text.replace(BRAND_SUFFIX_ANY, 'ZoʻrNavo'));
  WRONG_IN_WORD.lastIndex = 0;
  return r;
}

export interface ApostropheFinding {
  file: string;
  line: number;
  text: string;
  /** Satr literalining fayldagi boshlanishi/oxiri (tuzatish uchun). */
  start: number;
  end: number;
}

const UZ_FILE = /(^|[\\/])(uz|uz-Latn)\.(ts|json)$/;
const UZ_VAR = /(^uz|Uz|UzLatn|uzLatn)$/;
const UZ_PROP = new Set(['uz', 'uz-Latn', 'uzLatn']);

function lineOf(src: string, pos: number): number {
  let n = 1;
  for (let i = 0; i < pos; i++) if (src.charCodeAt(i) === 10) n++;
  return n;
}

/** Bitta fayldagi uz-Latn satrlaridagi notoʻgʻri apostroflar. */
export function scanSource(
  file: string,
  src: string,
  wholeFile = UZ_FILE.test(file),
): ApostropheFinding[] {
  const out: ApostropheFinding[] = [];
  if (file.endsWith('.json')) {
    // JSON: barcha satr qiymatlari (kalitlar emas)
    const re = /:\s*("(?:[^"\\]|\\.)*")/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      const lit = m[1]!;
      const value = JSON.parse(lit) as string;
      if (hasWrongUzApostrophe(value)) {
        const start = m.index + m[0].length - lit.length;
        out.push({ file, line: lineOf(src, start), text: value, start, end: start + lit.length });
      }
    }
    return out;
  }
  const sf = ts.createSourceFile(
    file,
    src,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const visit = (node: ts.Node, inUz: boolean): void => {
    let uz = inUz;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && UZ_VAR.test(node.name.text))
      uz = true;
    if (ts.isPropertyAssignment(node)) {
      const n = node.name;
      const key = ts.isIdentifier(n) || ts.isStringLiteral(n) ? n.text : undefined;
      if (key && UZ_PROP.has(key)) uz = true;
      // kalitning oʻzi tekshirilmaydi — faqat qiymat
      visit(node.initializer, uz);
      return;
    }
    // import/export yoʻllari va tur annotatsiyalari — matn emas
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
    if (
      uz &&
      (ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node))
    ) {
      if (hasWrongUzApostrophe(node.text)) {
        const start = node.getStart(sf);
        out.push({ file, line: lineOf(src, start), text: node.text, start, end: node.getEnd() });
      }
    }
    ts.forEachChild(node, (c) => visit(c, uz));
  };
  visit(sf, wholeFile);
  return out;
}

const SKIP_DIRS = new Set([
  'node_modules',
  '.next',
  'dist',
  'build',
  '.expo',
  '.turbo',
  'coverage',
  '__tests__',
  'android',
  'ios',
]);

export function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...listSourceFiles(p));
    else if (
      /\.(ts|tsx|json)$/.test(name) &&
      !/\.(test|spec|stories|d)\.(ts|tsx)$/.test(name) &&
      !/uz-Cyrl/.test(name)
    ) {
      if (name.endsWith('.json') && !UZ_FILE.test(name)) continue;
      out.push(p);
    }
  }
  return out;
}

/** Katalog(lar) boʻyicha skan; natija yoʻllari `root` ga nisbatan. */
export function scanApostrophes(root: string, dirs: string[]): ApostropheFinding[] {
  const out: ApostropheFinding[] = [];
  for (const d of dirs) {
    for (const f of listSourceFiles(join(root, d))) {
      const src = readFileSync(f, 'utf8');
      if (!/['`‘’ʼ]/.test(src)) continue;
      for (const x of scanSource(relative(root, f), src)) out.push(x);
    }
  }
  return out;
}

/** Topilmalarni fayl matnida tuzatadi (literal ichidagi apostroflar; tirnoq turi kerak boʻlsa saqlanadi). */
export function fixSource(src: string, findings: ApostropheFinding[]): string {
  let res = src;
  for (const f of [...findings].sort((a, b) => b.start - a.start)) {
    const lit = res.slice(f.start, f.end);
    const quote = lit[0]!;
    const inner = lit.slice(
      1,
      quote === '`' ? (lit.endsWith('`') ? -1 : lit.endsWith('${') ? -2 : -1) : -1,
    );
    const tail = lit.slice(1 + inner.length);
    let fixed = normalizeUzApostrophes(inner.replace(/\\'/g, "'"));
    if (quote === "'") fixed = fixed.replace(/'/g, "\\'");
    // ' qolmagan boʻlsa va qoʻsh tirnoq ishlatilgan boʻlsa — bir tirnoqqa oʻtkazish shart emas (prettier hal qiladi)
    res = res.slice(0, f.start) + quote + fixed + tail + res.slice(f.end);
  }
  return res;
}
