import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Hero foni (`-z-10`, hero'dan pastga cho'zilgan) `isolate` konteyner ichida bo'lsa, konteyner keyingi
 * (pozitsiyasiz) ActionBar ustidan chiziladi — ijro tugmasi ko'rinmaydi va bosilmaydi. Regressiya testi.
 */
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.tsx') ? [p] : [];
  });

describe('hero foni ActionBar ni yopmaydi', () => {
  it("cho'zilgan -z-10 fon `isolate` konteyner ichida emas", () => {
    const bad: string[] = [];
    for (const f of walk(join(__dirname, '..'))) {
      const src = readFileSync(f, 'utf8');
      const re =
        /className="[^"]*\bisolate\b[^"]*">\s*<div\s+aria-hidden\s+className="[^"]*-z-10[^"]*h-\[calc\(100%\+/g;
      if (re.test(src)) bad.push(f);
    }
    expect(bad).toEqual([]);
  });
});
