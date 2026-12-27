/**
 * Worker API manbasidan foydalanadi, lekin prod image'ida (`pnpm --filter @zornavo/worker deploy --prod`) faqat
 * worker'ning o'z bog'liqliklari bor. Agar worker modul grafi API'ning faqat-HTTP paketlarini (swagger, throttler,
 * fastify, jwt, ...) ish vaqtida import qilsa, worker ishga tushishda `MODULE_NOT_FOUND` bilan yiqiladi
 * (acceptance: BillingCoreModule controller'lar bilan bitta faylda edi → `@nestjs/swagger`; SmsModule
 * SmsWebhookController'ni olib kelardi → `@nestjs/throttler`).
 *
 * Statik tahlil: `main.ts` dan boshlab nisbiy importlar bo'ylab yuriladi (`import type` hisobga olinmaydi —
 * kompilyatsiyada o'chadi) va tashqi paketlar yig'iladi.
 */
import { existsSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import * as ts from 'typescript';

const readDeps = (pkg: string): Record<string, string> =>
  (
    JSON.parse(readFileSync(join(__dirname, '..', '..', pkg, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    }
  ).dependencies ?? {};

function resolveLocal(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec);
  for (const c of [`${base}.ts`, join(base, 'index.ts'), base])
    if (existsSync(c) && c.endsWith('.ts')) return c;
  return null;
}

const pkgName = (spec: string) =>
  spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]!;

/** Runtime (type-only bo'lmagan) importlar: fayl → tashqi paketlar va yo'llar. */
function runtimeGraph(entry: string): Map<string, string[]> {
  const external = new Map<string, string[]>(); // paket → uni import qilgan fayllar
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false);
    for (const st of sf.statements) {
      let spec: string | undefined;
      if (ts.isImportDeclaration(st)) {
        const clause = st.importClause;
        if (clause?.isTypeOnly) continue;
        // `import { type A, type B } from 'x'` — hammasi type bo'lsa ham o'chadi.
        if (
          clause &&
          !clause.name &&
          clause.namedBindings &&
          ts.isNamedImports(clause.namedBindings)
        ) {
          const els = clause.namedBindings.elements;
          if (els.length > 0 && els.every((e) => e.isTypeOnly)) continue;
        }
        spec = (st.moduleSpecifier as ts.StringLiteral).text;
      } else if (ts.isExportDeclaration(st) && st.moduleSpecifier && !st.isTypeOnly) {
        spec = (st.moduleSpecifier as ts.StringLiteral).text;
      }
      if (!spec) continue;
      if (spec.startsWith('.')) {
        const target = resolveLocal(file, spec);
        if (target) queue.push(target);
        continue;
      }
      if (spec.startsWith('node:') || builtinModules.includes(spec)) continue;
      const name = pkgName(spec);
      external.set(name, [...(external.get(name) ?? []), file]);
    }
  }
  return external;
}

describe('worker modul grafi', () => {
  it("API'ning worker'da yo'q bog'liqliklarini ish vaqtida import qilmaydi", () => {
    const workerDeps = readDeps('worker');
    const apiOnly = Object.keys(readDeps('api')).filter((d) => !(d in workerDeps));
    expect(apiOnly).toContain('@nestjs/swagger');
    const graph = runtimeGraph(join(__dirname, 'main.ts'));
    expect(graph.size).toBeGreaterThan(5);
    const leaks = apiOnly
      .filter((d) => graph.has(d))
      .map(
        (d) =>
          `${d} ← ${graph
            .get(d)!
            .map((f) => f.replace(resolve(__dirname, '..', '..'), ''))
            .join(', ')}`,
      );
    expect(leaks).toEqual([]);
  });
});
