/**
 * JSX/TSX ichida i18n'siz qattiq yozilgan foydalanuvchi matnlarini topadi:
 *  - harfli JSX matn tugunlari (`<p>Salom</p>`),
 *  - `{'Salom'}` / `{"Salom"}` / `{`Salom`}` ko'rinishidagi to'g'ridan-to'g'ri satr bolalar,
 *  - ko'rinadigan atributlar (aria-label, placeholder, title, alt, label, accessibilityLabel …) satr qiymatlari.
 *
 * Istisnolar: brend nomlari va belgilar (ALLOW), `i18n-ignore` izohi bor qator yoki undan oldingi qator,
 * test/story/mock fayllari.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

export interface Finding {
  file: string;
  line: number;
  kind: 'text' | 'attr' | 'literal' | 'call' | 'prop';
  attr?: string;
  text: string;
}

export const VISIBLE_ATTRS = new Set([
  'aria-label',
  'aria-description',
  'aria-placeholder',
  'aria-roledescription',
  'aria-valuetext',
  'placeholder',
  'title',
  'alt',
  'label',
  'accessibilityLabel',
  'accessibilityHint',
]);

/**
 * Tarjima qilinmaydigan so'z va belgilar (brend, mahsulot nomlari, texnik qisqartmalar).
 * Matndan bular olib tashlangandan keyin harf qolmasa — topilma hisoblanmaydi.
 */
export const ALLOW: RegExp[] = [
  /\b(App Store|Google Play|Playmobile|OnlineGroup)\b/g,
  /\b(Zo[ʻ'‘’]rNavo|Zornavo)( Studio| Admin| Premium| Wrapped)?\b/g,
  /\b(Premium|Duo|Family|Lossless|Wrapped)\b/g,
  /\b(Click|Payme|Uzum|Visa|Mastercard|Humo|Uzcard|Google|Apple|Telegram|Instagram|YouTube|TikTok|Facebook|Spotify|Eskiz|Expo|Cloudflare|Turnstile|E-IMZO)\b/g,
  /\b(AI|ISRC|UPC|ISWC|IPI|HLS|AAC|FLAC|WAV|MP3|LUFS|CSV|PDF|JSON|API|URL|SMS|OTP|TOTP|2FA|MFA|QR|IP|ID|UZS|USD|EUR|RUB|CDN|DNS|SMTP|S3|JWT|HMAC|iOS|Android|Web|OK|PRO|BETA|DEV|kbps|Hz|kHz|dB|px|ms|KB|MB|GB|TB)\b/g,
  /\b(uz-Latn|uz-Cyrl|ru|en)\b/g,
  /(O['ʻ‘]zbek(cha)?|Ўзбек(ча)?|Русский|English)/g, // tillar o'z nomida (endonim) — tarjima qilinmaydi
  /\b[\w-]+(\.[\w-]+)*\.(uz|com|ru|net|org|io)\b/g, // domenlar
  /\b(O['ʻ‘]z|Ўз|Ру|En|EN|RU|UZ)\b/g,
  /(\b(Space|Esc|Enter|Ctrl|Shift|Alt|Tab|Backspace|Cmd)\b|⌘)(\s*\+?\s*[A-Z]\b)?/g, // klaviatura tugmalari
  /%s/g, // Next.js metadata shabloni
  /^v$/g, // versiya prefiksi ("v{version}")
  /^[A-Z]$/g, // bitta harf (masalan, avatar bosh harfi, "E" explicit belgisi)
  /\bfeat\./g, // qo'shiq nomidagi xalqaro belgi (ishtirokchi artist), barcha tillarda bir xil
];

const IGNORE_FILE =
  /\/(messages|locales|i18n)\/|(\.test|\.spec|\.stories|\.e2e)\.[tj]sx?$|\/(__tests__|__mocks__|e2e|test|tests)\/|\/mock[^/]*\.[tj]sx?$|\/mock\/|next-env\.d\.ts$/;

const LETTER = /\p{L}/u;
/** `nav.dashboard` kabi i18n kaliti (bo'shliqsiz, nuqtali). */
const I18N_KEY = /^[A-Za-z_][\w-]*(\.[\w-]+)+$/;

export function hasVisibleLetters(raw: string): boolean {
  let s = raw.replace(/\s+/g, ' ').trim();
  if (!s) return false;
  // HTML entity'lar (&nbsp; &middot;) — matn emas
  s = s.replace(/&[a-z]+;|&#\d+;/gi, ' ');
  for (const re of ALLOW) s = s.replace(re, ' ');
  return LETTER.test(s);
}

function lineOf(sf: ts.SourceFile, pos: number) {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

function isIgnored(lines: string[], line: number) {
  return /i18n-ignore/.test(lines[line - 1] ?? '') || /i18n-ignore/.test(lines[line - 2] ?? '');
}

/** Ifodadan ko'rinadigan satr(lar)ni ajratadi: literal, shablon, `a ? 'x' : 'y'`, `a && 'x'`, `a ?? 'x'`. */
function stringValues(node: ts.Node | undefined): string[] {
  if (!node) return [];
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isJsxExpression(node)) return stringValues(node.expression);
  if (ts.isParenthesizedExpression(node)) return stringValues(node.expression);
  if (ts.isTemplateExpression(node)) {
    // `${a} matn` — statik qismlarni birlashtirib tekshiramiz
    return [[node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(' ')];
  }
  if (ts.isConditionalExpression(node))
    return [...stringValues(node.whenTrue), ...stringValues(node.whenFalse)];
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return stringValues(node.right);
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken)
      return [...stringValues(node.left), ...stringValues(node.right)];
  }
  return [];
}

/** UI konfiguratsiya obyektlaridagi ko'rinadigan maydonlar (`{ label: 'Saqlash' }`, ustun `header`, toast `description`). */
export const VISIBLE_PROPS = new Set([
  'label',
  'title',
  'description',
  'header',
  'placeholder',
  'hint',
  'subtitle',
  'emptyText',
  'cta',
  'tooltip',
  'ariaLabel',
  'confirmLabel',
  'cancelLabel',
]);

/** `viewport` (themeColor va h.k.) — matn emas. Metadata (`title`, `description`) tekshiriladi. */
function isInsideMessagesObject(node: ts.Node): boolean {
  for (let p: ts.Node | undefined = node.parent; p; p = p.parent) {
    if (ts.isVariableDeclaration(p)) return p.name.getText() === 'viewport';
  }
  return false;
}

/** Placeholder'dagi format namunalari: URL, email, kod/slug ("UZ-ABC-26-00001", "abcd-efgh", "royalty."). */
const FORMAT_SAMPLE =
  /^(https?:\/\/\S*|[\w.+-]+@[\w.-]+|[A-Za-z0-9]*[-_.:/][A-Za-z0-9\-_.:/…@]*|[a-z_.]+)$/;

/** Foydalanuvchiga ko'rsatiladigan xabar funksiyalari: toast(...), toast.error(...), alert/confirm/prompt. */
function isMessageCall(expr: ts.Expression): boolean {
  if (ts.isIdentifier(expr)) return ['toast', 'alert', 'confirm', 'prompt'].includes(expr.text);
  if (ts.isPropertyAccessExpression(expr)) {
    const obj = expr.expression;
    if (ts.isIdentifier(obj) && obj.text === 'toast') return true;
    if (ts.isIdentifier(obj) && obj.text === 'window')
      return ['alert', 'confirm', 'prompt'].includes(expr.name.text);
    if (ts.isIdentifier(obj) && obj.text === 'Alert') return expr.name.text === 'alert';
  }
  return false;
}

/** Yorliq jadvallari: `const PROVIDER_LABEL = { promo: 'Promo' }` — qiymatlari UI'da ko'rsatiladi. */
const LABEL_MAP_NAME = /(LABELS?|NAMES|TEXTS?|TITLES?)$/;

function labelMapValues(node: ts.VariableDeclaration, sf: ts.SourceFile): ts.PropertyAssignment[] {
  if (!LABEL_MAP_NAME.test(node.name.getText(sf)) || !node.initializer) return [];
  let init: ts.Expression = node.initializer;
  while (
    ts.isAsExpression(init) ||
    ts.isSatisfiesExpression(init) ||
    ts.isParenthesizedExpression(init)
  )
    init = init.expression;
  if (!ts.isObjectLiteralExpression(init)) return [];
  return init.properties.filter(ts.isPropertyAssignment);
}

export function scanSource(fileName: string, source: string): Finding[] {
  const sf = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const lines = source.split('\n');
  const out: Finding[] = [];
  const push = (node: ts.Node, f: Omit<Finding, 'file' | 'line'>) => {
    const line = lineOf(sf, node.getStart(sf));
    if (!isIgnored(lines, line)) out.push({ file: fileName, line, ...f });
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      if (hasVisibleLetters(node.text))
        push(node, { kind: 'text', text: node.text.replace(/\s+/g, ' ').trim() });
    } else if (
      ts.isJsxExpression(node) &&
      node.parent &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    ) {
      for (const v of stringValues(node.expression))
        if (hasVisibleLetters(v)) push(node, { kind: 'literal', text: v.trim() });
    } else if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(sf);
      if (VISIBLE_ATTRS.has(name)) {
        for (const v of stringValues(node.initializer)) {
          if (name === 'placeholder' && FORMAT_SAMPLE.test(v.trim())) continue;
          if (hasVisibleLetters(v)) push(node, { kind: 'attr', attr: name, text: v.trim() });
        }
      }
    } else if (
      ts.isPropertyAssignment(node) &&
      VISIBLE_PROPS.has(node.name.getText(sf).replace(/['"]/g, '')) &&
      !isInsideMessagesObject(node)
    ) {
      for (const v of stringValues(node.initializer))
        if (
          hasVisibleLetters(v) &&
          /\p{Ll}/u.test(v) &&
          !I18N_KEY.test(v) &&
          !/^[!a-z0-9:-]+(\s[!a-z0-9:/\[\]().-]+)*$/.test(v)
        )
          push(node, { kind: 'prop', attr: node.name.getText(sf), text: v.trim() });
    } else if (ts.isVariableDeclaration(node)) {
      for (const pa of labelMapValues(node, sf)) {
        for (const v of stringValues(pa.initializer))
          if (hasVisibleLetters(v) && /\p{Ll}/u.test(v) && !I18N_KEY.test(v))
            push(pa, { kind: 'prop', attr: node.name.getText(sf), text: v.trim() });
      }
    } else if (ts.isCallExpression(node) && isMessageCall(node.expression)) {
      for (const a of node.arguments.slice(0, 2))
        for (const v of stringValues(a))
          if (hasVisibleLetters(v)) push(node, { kind: 'call', text: v.trim() });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

export function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      if (name === 'node_modules' || name === '.next' || name === 'dist' || name.startsWith('.'))
        continue;
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name) && !name.endsWith('.d.ts') && !IGNORE_FILE.test(p)) out.push(p);
    }
  };
  walk(dir);
  return out.sort();
}

export function scanDirs(root: string, dirs: string[]): Finding[] {
  return dirs.flatMap((d) =>
    listSourceFiles(join(root, d)).flatMap((f) =>
      scanSource(relative(root, f), readFileSync(f, 'utf8')),
    ),
  );
}

export function formatFindings(findings: Finding[]): string {
  return findings
    .map(
      (f) =>
        `${f.file}:${f.line} [${f.kind}${f.attr ? `:${f.attr}` : ''}] ${JSON.stringify(f.text)}`,
    )
    .join('\n');
}
