// ESM yig'mada har bir eksport qilingan `const x = chaqiruv(...)` ni `/*#__PURE__*/ (() => chaqiruv(...))()` ga o'raydi.
// Sababi: bundler `z.object(...)` ni "yon ta'siri bor" deb hisoblab, ishlatilmagan sxemalarni ham har sahifaga qo'shadi
// va brauzer ularni ishga tushiradi. O'ralgan holda faqat import qilingan sxemalar qoladi. CJS (API, worker) o'zgarmaydi.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const root = new URL('../dist/esm/', import.meta.url).pathname;
const PURE = '/*#__PURE__*/ (() => ';

/** Ichida (funksiya tanasidan tashqarida) chaqiruv bormi. */
function hasCall(node) {
  if (ts.isFunctionLike(node)) return false;
  return (
    ts.isCallExpression(node) || ts.isNewExpression(node) || ts.forEachChild(node, hasCall) === true
  );
}

function wrap(code) {
  const sf = ts.createSourceFile('x.js', code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS);
  const edits = [];
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st) || !(st.declarationList.flags & ts.NodeFlags.Const)) continue;
    for (const { initializer: i } of st.declarationList.declarations) {
      if (!i) continue;
      const literal = ts.isObjectLiteralExpression(i) || ts.isArrayLiteralExpression(i);
      const text = code.slice(i.getStart(sf), i.end);
      if (!ts.isCallExpression(i) && !(literal && hasCall(i))) continue;
      if (/\bawait\b/.test(text)) continue;
      edits.push([
        i.getStart(sf),
        i.end,
        `${PURE}${literal && text[0] === '{' ? `(${text})` : text})()`,
      ]);
    }
  }
  return edits.reverse().reduce((s, [a, b, t]) => s.slice(0, a) + t + s.slice(b), code);
}

for (const f of readdirSync(root, { recursive: true })) {
  if (!f.endsWith('.js')) continue;
  const path = join(root, f);
  const code = readFileSync(path, 'utf8');
  if (!code.includes(PURE)) writeFileSync(path, wrap(code));
}
