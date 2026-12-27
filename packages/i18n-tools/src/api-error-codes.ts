/**
 * API klientlarga qaytaradigan xato kodlarini manba kodidan yig'adi (TypeScript AST):
 *  - `Errors.unauthorized|forbidden|notFound|conflict|badRequest|tooManyRequests|serviceUnavailable(...)`
 *  - `new AppException(status, code, message, ...)`
 *  - global filtrning standart kodlari (DEFAULT_CODES, INTERNAL_ERROR, ...).
 * Kod ifodasi: satr literal, `CONST.key` (shu fayldagi yoki `@zornavo/shared` dagi obyekt), shu fayldagi
 * satr konstanta, `a ? 'X' : 'Y'`. Aniqlab bo'lmaganlari `unresolved` ro'yxatida qaytadi.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

export interface ExtractedCode {
  code: string;
  /** API matni (o'zbekcha) — tarjima uchun asos. */
  message?: string;
  file: string;
  line: number;
}

export interface ExtractResult {
  codes: Map<string, ExtractedCode[]>;
  unresolved: { file: string; line: number; expr: string }[];
}

/** Errors.* funksiyalari: kod argumenti indeksi, xabar argumenti indeksi, standart kod. */
const ERROR_FNS: Record<string, { code: number; message: number; def?: string }> = {
  unauthorized: { code: 1, message: 0, def: 'UNAUTHORIZED' },
  forbidden: { code: 1, message: 0, def: 'FORBIDDEN' },
  notFound: { code: 1, message: 0, def: 'NOT_FOUND' },
  conflict: { code: 0, message: 1 },
  badRequest: { code: 0, message: 1 },
  tooManyRequests: { code: 1, message: 2, def: 'TOO_MANY_REQUESTS' },
  serviceUnavailable: { code: 0, message: 1 },
};

/** Global filtr va freymvork darajasidagi kodlar (all-exceptions.filter.ts). */
export const FRAMEWORK_CODES = [
  'BAD_REQUEST',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'METHOD_NOT_ALLOWED',
  'CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'UNPROCESSABLE_ENTITY',
  'TOO_MANY_REQUESTS',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
  'ERROR',
];

function listTs(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== 'node_modules' && name !== 'test-utils') out.push(...listTs(p));
    } else if (
      name.endsWith('.ts') &&
      !/\.(spec|test|e2e-spec)\.ts$/.test(name) &&
      !name.endsWith('.d.ts')
    )
      out.push(p);
  }
  return out;
}

type Lookup = Record<string, unknown>;

export function extractApiErrorCodes(
  apiSrc: string,
  root: string,
  sharedExports: Lookup,
): ExtractResult {
  const codes = new Map<string, ExtractedCode[]>();
  const unresolved: ExtractResult['unresolved'] = [];
  for (const file of listTs(apiSrc)) {
    const src = readFileSync(file, 'utf8');
    if (!src.includes('Errors.') && !src.includes('AppException(') && !src.includes('statusCode'))
      continue;
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true);
    const rel = relative(root, file);
    // Shu fayldagi `const X = 'CODE'` va `const X = { a: 'CODE' }` konstantalari
    const localStr = new Map<string, string>();
    const localObj = new Map<string, Record<string, string>>();
    const collect = (n: ts.Node) => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
        let init: ts.Expression = n.initializer;
        while (
          ts.isAsExpression(init) ||
          ts.isSatisfiesExpression(init) ||
          ts.isParenthesizedExpression(init)
        )
          init = init.expression;
        if (ts.isStringLiteral(init)) localStr.set(n.name.text, init.text);
        else if (ts.isObjectLiteralExpression(init)) {
          const o: Record<string, string> = {};
          for (const p of init.properties)
            if (ts.isPropertyAssignment(p) && ts.isStringLiteral(p.initializer))
              o[p.name.getText(sf).replace(/['"]/g, '')] = p.initializer.text;
          localObj.set(n.name.text, o);
        }
      }
      ts.forEachChild(n, collect);
    };
    collect(sf);

    const resolve = (e: ts.Expression | undefined): string[] | null => {
      if (!e) return null;
      while (ts.isAsExpression(e) || ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e))
        e = e.expression;
      if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return [e.text];
      if (ts.isConditionalExpression(e)) {
        const a = resolve(e.whenTrue);
        const b = resolve(e.whenFalse);
        return a && b ? [...a, ...b] : null;
      }
      if (ts.isIdentifier(e) && localStr.has(e.text)) return [localStr.get(e.text)!];
      if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression)) {
        const obj = e.expression.text;
        const key = e.name.text;
        const local = localObj.get(obj)?.[key];
        if (local) return [local];
        const shared = sharedExports[obj] as Record<string, unknown> | undefined;
        if (shared && typeof shared[key] === 'string') return [shared[key] as string];
      }
      return null;
    };
    const textOf = (e: ts.Expression | undefined) =>
      e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) ? e.text : undefined;

    const add = (code: string, message: string | undefined, node: ts.Node) => {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      const list = codes.get(code) ?? [];
      list.push({ code, message, file: rel, line });
      codes.set(code, list);
    };

    const visit = (n: ts.Node) => {
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        ts.isIdentifier(n.expression.expression) &&
        n.expression.expression.text === 'Errors'
      ) {
        const spec = ERROR_FNS[n.expression.name.text];
        if (spec) {
          const arg = n.arguments[spec.code];
          const msg = textOf(n.arguments[spec.message]);
          if (!arg && spec.def) add(spec.def, msg, n);
          else {
            const r = resolve(arg);
            if (r) r.forEach((c) => add(c, msg, n));
            else
              unresolved.push({
                file: rel,
                line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1,
                expr: arg?.getText(sf) ?? '',
              });
          }
        }
      } else if (
        ts.isNewExpression(n) &&
        ts.isIdentifier(n.expression) &&
        n.expression.text === 'AppException' &&
        n.arguments
      ) {
        const r = resolve(n.arguments[1]);
        const msg = textOf(n.arguments[2]);
        if (r) r.forEach((c) => add(c, msg, n));
        else
          unresolved.push({
            file: rel,
            line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1,
            expr: n.arguments[1]?.getText(sf) ?? '',
          });
      } else if (ts.isObjectLiteralExpression(n)) {
        // To'g'ridan-to'g'ri javob: `reply.send({ statusCode: 503, code: 'OVERLOADED', message })` (middleware/hook'lar)
        const prop = (name: string) =>
          n.properties.find(
            (p): p is ts.PropertyAssignment =>
              ts.isPropertyAssignment(p) && p.name.getText(sf) === name,
          );
        const status = prop('statusCode');
        const code = prop('code');
        if (
          status &&
          code &&
          ts.isNumericLiteral(status.initializer) &&
          Number(status.initializer.text) >= 400
        ) {
          const c = textOf(code.initializer);
          if (c && /^[A-Z][A-Z0-9_]+$/.test(c)) add(c, textOf(prop('message')?.initializer), n);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  for (const c of FRAMEWORK_CODES)
    if (!codes.has(c))
      codes.set(c, [
        { code: c, file: 'apps/api/src/common/filters/all-exceptions.filter.ts', line: 0 },
      ]);
  return { codes, unresolved };
}
